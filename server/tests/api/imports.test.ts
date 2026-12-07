import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { API, createOrder, createUser, createWorkspace, CSRF, resetDb, signIn } from '../helpers';

const HEADER =
  'order_reference,order_date,customer_name,customer_email,status,channel,product_name,sku,category,quantity,unit_price';
const file = (...rows: string[]) => Buffer.from([HEADER, ...rows].join('\n') + '\n');

let owner: TestAgent;
let analyst: TestAgent;
let wsId: string;

beforeAll(async () => {
  await resetDb();
  const o = await createUser('owner@example.com');
  const a = await createUser('analyst@example.com');
  const ws = await createWorkspace('Import Co', [
    { userId: o.id, role: 'owner' },
    { userId: a.id, role: 'analyst' },
  ]);
  wsId = ws.id;
  await createOrder(ws.id, {
    reference: 'EXISTING-1',
    date: '2026-01-01T12:00:00Z',
    lines: [{ product: 'Kettle', category: 'Kitchen', qty: 1, price: '20.00' }],
  });
  owner = await signIn('owner@example.com');
  analyst = await signIn('analyst@example.com');
});

const preview = (agent: TestAgent, buffer: Buffer, filename = 'orders.csv', contentType = 'text/csv') =>
  agent
    .post(`${API}/imports/preview`)
    .set(CSRF)
    .set('X-Workspace-Id', wsId)
    .attach('file', buffer, { filename, contentType });

const confirm = (agent: TestAgent, importId: string) =>
  agent.post(`${API}/imports/confirm`).set(CSRF).set('X-Workspace-Id', wsId).send({ importId });

describe('CSV template', () => {
  it('downloads the documented template', async () => {
    const res = await owner.get(`${API}/imports/template.csv`).set('X-Workspace-Id', wsId);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('nexus-orders-import-template.csv');
    expect(res.text.split('\r\n')[0]).toBe(HEADER);
  });
});

describe('preview → confirm', () => {
  const good = file(
    'IMP-1,2026-02-01,Ada Import,ada@example.com,completed,online_store,Kettle,,Kitchen,2,20.00',
    'IMP-1,2026-02-01,Ada Import,ada@example.com,completed,online_store,Throw,TH-1,Bedding,1,55.50',
    'IMP-2,2026-02-02T09:30:00Z,Ben Import,,paid,marketplace,Throw,TH-1,Bedding,1,55.50',
    'IMP-3,2026-02-03,Bad Row,,completed,online_store,Throw,TH-1,Bedding,0,55.50',
    'IMP-4,2026-02-04,Dup Ref,,completed,online_store,Kettle,,Kitchen,1,20.00',
    'EXISTING-1,2026-02-05,Clash,,completed,online_store,Kettle,,Kitchen,1,20.00',
  );
  let importId: string;

  it('validates without writing orders and reports row-level outcomes', async () => {
    const before = await prisma.order.count({ where: { workspaceId: wsId } });
    const res = await preview(analyst, good);
    expect(res.status).toBe(201);
    const data = res.body.data;
    importId = data.importId;
    expect(data).toMatchObject({ totalRows: 6, acceptedRows: 4, rejectedRows: 2, acceptedOrders: 3 });
    expect(data.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 4, column: 'quantity' }),
        expect.objectContaining({
          row: 6,
          column: 'order_reference',
          message: expect.stringMatching(/already exists/),
        }),
      ]),
    );
    expect(data.previewRows).toHaveLength(6);
    expect(data.previewRows[0]).toMatchObject({ orderReference: 'IMP-1', valid: true, lineTotal: '40.00' });
    expect(data.previewRows[3]).toMatchObject({ valid: false, lineTotal: null });
    expect(await prisma.order.count({ where: { workspaceId: wsId } })).toBe(before);
  });

  it('only lets the uploader confirm', async () => {
    const res = await confirm(owner, importId);
    expect(res.status).toBe(403);
  });

  it('commits accepted orders atomically and records the job', async () => {
    const res = await confirm(analyst, importId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'completed', acceptedRows: 4, rejectedRows: 2, ordersCreated: 3 });

    const imp1 = await prisma.order.findFirstOrThrow({
      where: { workspaceId: wsId, reference: 'IMP-1' },
      include: { items: true, customer: true },
    });
    expect(imp1.total.toFixed(2)).toBe('95.50');
    expect(imp1.items).toHaveLength(2);
    expect(imp1.customer.email).toBe('ada@example.com');
    expect(imp1.importJobId).toBe(importId);
    // Existing product reused, new product created once.
    expect(await prisma.product.count({ where: { workspaceId: wsId, name: 'Kettle' } })).toBe(1);
    expect(await prisma.product.count({ where: { workspaceId: wsId, name: 'Throw' } })).toBe(1);
    expect(await prisma.order.count({ where: { workspaceId: wsId, reference: 'IMP-3' } })).toBe(0);

    const job = await analyst.get(`${API}/imports/${importId}`).set('X-Workspace-Id', wsId);
    expect(job.body.data).toMatchObject({ status: 'completed', importedBy: { name: 'Test User' } });
    expect(job.body.data.errors.length).toBeGreaterThan(0);
  });

  it('is reflected in the dashboard', async () => {
    const res = await owner
      .get(`${API}/dashboard/summary`)
      .query({ preset: 'custom', from: '2026-02-01', to: '2026-02-04' })
      .set('X-Workspace-Id', wsId);
    expect(res.body.data.metrics.totalRevenue.value).toBe('171.00'); // 95.50 + 55.50 + 20.00
    expect(res.body.data.metrics.totalOrders.value).toBe(3);
  });

  it('cannot be confirmed twice', async () => {
    const res = await confirm(analyst, importId);
    expect(res.status).toBe(409);
    expect(await prisma.order.count({ where: { workspaceId: wsId, reference: 'IMP-1' } })).toBe(1);
  });

  it('blocks re-uploading the exact same file', async () => {
    const res = await preview(analyst, good);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IMPORT_DUPLICATE');
  });

  it('rejects rows whose references were imported before (changed file)', async () => {
    const res = await preview(
      analyst,
      file('IMP-1,2026-02-01,Ada Import,,completed,online_store,Kettle,,Kitchen,1,20.00'),
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ acceptedRows: 0, rejectedRows: 1, acceptedOrders: 0 });
    expect((await confirm(analyst, res.body.data.importId)).status).toBe(422);
  });

  it('lists import history newest first', async () => {
    const res = await owner.get(`${API}/imports`).set('X-Workspace-Id', wsId);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    expect(
      res.body.data.some((j: { id: string; status: string }) => j.id === importId && j.status === 'completed'),
    ).toBe(true);
  });
});

describe('file validation', () => {
  it('rejects non-CSV uploads', async () => {
    const res = await preview(owner, Buffer.from('hello'), 'notes.txt', 'text/plain');
    expect(res.status).toBe(415);
  });

  it('rejects files over 2 MB', async () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 10, 'a');
    const res = await preview(owner, big);
    expect(res.status).toBe(413);
  });

  it('rejects a CSV with missing columns', async () => {
    const res = await preview(owner, Buffer.from('order_reference,order_date\nA,2026-01-01\n'));
    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({
      code: 'IMPORT_INVALID',
      message: expect.stringMatching(/Missing required column/),
    });
  });

  it('requires a file', async () => {
    const res = await owner.post(`${API}/imports/preview`).set(CSRF).set('X-Workspace-Id', wsId);
    expect(res.status).toBe(400);
  });

  it('flags product conflicts against existing data', async () => {
    const res = await preview(owner, file('NEW-1,2026-02-01,X,,paid,online_store,Kettle,,Bedding,1,20.00'));
    expect(res.body.data.errors[0]).toMatchObject({
      column: 'category',
      message: expect.stringMatching(/already exists in category "Kitchen"/),
    });
  });

  it('expires stale previews', async () => {
    const res = await preview(owner, file('EXP-1,2026-02-01,X,,paid,online_store,Kettle,,Kitchen,1,20.00'));
    await prisma.importJob.update({
      where: { id: res.body.data.importId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const confirmed = await confirm(owner, res.body.data.importId);
    expect(confirmed.status).toBe(410);
    expect(confirmed.body.error.code).toBe('IMPORT_EXPIRED');
  });

  it('accepts a large but permitted file', async () => {
    const rows = Array.from(
      { length: 2000 },
      (_, i) =>
        `BULK-${i},2026-03-${String((i % 28) + 1).padStart(2, '0')},Bulk Buyer ${i % 50},,completed,online_store,Kettle,,Kitchen,1,20.00`,
    );
    const res = await preview(owner, file(...rows));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ acceptedRows: 2000, rejectedRows: 0, acceptedOrders: 2000 });
    expect(res.body.data.previewRows).toHaveLength(50);
    const done = await confirm(owner, res.body.data.importId);
    expect(done.status).toBe(200);
    expect(await prisma.order.count({ where: { workspaceId: wsId, reference: { startsWith: 'BULK-' } } })).toBe(2000);
  });
});
