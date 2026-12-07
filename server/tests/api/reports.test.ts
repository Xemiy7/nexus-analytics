import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { API, createOrder, createUser, createWorkspace, resetDb, signIn } from '../helpers';

let analyst: TestAgent;
let wsId: string;
let kitchenId: string;

beforeAll(async () => {
  await resetDb();
  const owner = await createUser('owner@example.com');
  const analystUser = await createUser('analyst@example.com');
  const ws = await createWorkspace('Reports Co', [
    { userId: owner.id, role: 'owner' },
    { userId: analystUser.id, role: 'analyst' },
  ]);
  wsId = ws.id;

  // 30 orders on distinct days, cycling statuses/channels, plus a few with tricky text.
  const statuses = ['completed', 'paid', 'refunded'] as const;
  const channels = ['online_store', 'marketplace'] as const;
  for (let i = 0; i < 30; i++) {
    await createOrder(ws.id, {
      reference: `R-${String(i + 1).padStart(3, '0')}`,
      date: new Date(Date.UTC(2026, 3, 1 + i, 12)).toISOString(),
      status: statuses[i % 3],
      channel: channels[i % 2],
      customer: i % 5 === 0 ? 'Zoe Quinn' : 'Max Mustermann',
      lines: [
        {
          product: i % 4 === 0 ? 'Kettle' : 'Blanket',
          category: i % 4 === 0 ? 'Kitchen' : 'Bedding',
          qty: 1,
          price: `${(i + 1) * 10}.00`,
        },
      ],
    });
  }
  // Same total as R-001 (10.00) to exercise the stable tie-breaker.
  await createOrder(ws.id, {
    reference: 'TIE-1',
    date: '2026-04-01T12:00:00Z',
    lines: [{ product: 'Blanket', qty: 1, price: '10.00' }],
  });
  await createOrder(ws.id, {
    reference: 'INJ-1',
    date: '2026-06-01T12:00:00Z',
    customer: '=HYPERLINK("http://evil.example","Click")',
    lines: [{ product: 'Mug, "Large"', category: 'Kitchen', qty: 1, price: '5.00' }],
  });
  kitchenId = (await prisma.category.findFirstOrThrow({ where: { workspaceId: ws.id, name: 'Kitchen' } })).id;
  analyst = await signIn('analyst@example.com');
});

const report = (query: Record<string, string | number | string[]>) =>
  analyst.get(`${API}/reports/orders`).query(query).set('X-Workspace-Id', wsId);

describe('GET /reports/orders', () => {
  it('paginates on the server and reports totals', async () => {
    const res = await report({ pageSize: 10, page: 2 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ page: 2, pageSize: 10, total: 32, totalPages: 4 });
    expect(res.body.data.items).toHaveLength(10);
  });

  it('clamps an out-of-range page to the last page', async () => {
    const res = await report({ pageSize: 10, page: 99 });
    expect(res.body.data.page).toBe(4);
    expect(res.body.data.items).toHaveLength(2);
  });

  it('filters by status and channel (multi-value)', async () => {
    const res = await report({ status: 'refunded', channel: 'marketplace', pageSize: 100 });
    const items = res.body.data.items as Array<{ status: string; channel: string }>;
    expect(items.length).toBe(5);
    expect(items.every((o) => o.status === 'refunded' && o.channel === 'marketplace')).toBe(true);

    const multi = await report({ status: ['paid', 'refunded'], pageSize: 100 });
    expect(multi.body.data.total).toBe(20);
  });

  it('filters by category and date range (inclusive)', async () => {
    const byCategory = await report({ categoryId: kitchenId, pageSize: 100 });
    expect(byCategory.body.data.total).toBe(9); // R-001,005,…,029 (8) + INJ-1
    const byDate = await report({ from: '2026-04-05', to: '2026-04-07' });
    expect(byDate.body.data.items.map((o: { reference: string }) => o.reference).sort()).toEqual([
      'R-005',
      'R-006',
      'R-007',
    ]);
  });

  it('searches reference, customer name and product name', async () => {
    expect((await report({ q: 'R-01' })).body.data.total).toBe(10);
    expect((await report({ q: 'zoe' })).body.data.total).toBe(6);
    expect((await report({ q: 'kettle' })).body.data.total).toBe(8);
    expect((await report({ q: 'no-such-thing' })).body.data).toMatchObject({ total: 0, items: [] });
  });

  it('sorts by amount with a stable tie-breaker', async () => {
    const asc = await report({ sort: 'total', dir: 'asc', pageSize: 3 });
    const refs = asc.body.data.items.map((o: { total: string }) => o.total);
    expect(refs).toEqual(['5.00', '10.00', '10.00']);
    const again = await report({ sort: 'total', dir: 'asc', pageSize: 3 });
    expect(again.body.data.items.map((o: { id: string }) => o.id)).toEqual(
      asc.body.data.items.map((o: { id: string }) => o.id),
    );
  });

  it('sums the filtered result set', async () => {
    const res = await report({ status: 'completed', channel: 'online_store', pageSize: 1 });
    // completed + online_store → i ≡ 0 (mod 6): totals 10, 70, 130, 190, 250 → 650, plus TIE-1 (10) and INJ-1 (5)
    expect(res.body.data.filteredTotal).toBe('665.00');
  });

  it('validates query parameters', async () => {
    expect((await report({ sort: 'customer' })).status).toBe(400);
    expect((await report({ pageSize: 1000 })).status).toBe(400);
    expect((await report({ status: 'shipped' })).status).toBe(400);
    expect((await report({ from: '2026-04-10', to: '2026-04-01' })).status).toBe(400);
  });
});

describe('GET /exports/orders.csv', () => {
  it('exports exactly the filtered rows with a dated filename', async () => {
    const res = await analyst
      .get(`${API}/exports/orders.csv`)
      .query({ status: 'refunded', channel: 'marketplace', sort: 'orderDate', dir: 'asc' })
      .set('X-Workspace-Id', wsId);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="nexus-orders-report-\d{4}-\d{2}-\d{2}\.csv"/,
    );
    const lines = res.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'order_reference,order_date,customer_name,customer_email,status,channel,categories,items,currency,total',
    );
    expect(lines).toHaveLength(6);
    expect(lines[1]).toMatch(/^R-006,2026-04-06 12:00,/);
  });

  it('escapes delimiters and neutralises spreadsheet formulas', async () => {
    const res = await analyst.get(`${API}/exports/orders.csv`).query({ q: 'INJ-1' }).set('X-Workspace-Id', wsId);
    const row = res.text.trim().split('\r\n')[1]!;
    expect(row).toContain(`"'=HYPERLINK(""http://evil.example"",""Click"")"`);
    expect(row.startsWith('INJ-1,')).toBe(true);
  });

  it('records an audit entry', async () => {
    expect(await prisma.auditLog.count({ where: { workspaceId: wsId, action: 'report.exported' } })).toBeGreaterThan(0);
  });
});

describe('GET /reports/categories', () => {
  it('lists the workspace categories alphabetically', async () => {
    const res = await analyst.get(`${API}/reports/categories`).set('X-Workspace-Id', wsId);
    // "General" is the helper's default category, created alongside the TIE-1 fixture.
    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['Bedding', 'General', 'Kitchen']);
  });
});
