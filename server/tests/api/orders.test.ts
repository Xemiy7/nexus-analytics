import { formatInTimeZone } from 'date-fns-tz';
import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { saleInstant } from '../../src/modules/orders/orders.service';
import { API, createOrder, createUser, createWorkspace, CSRF, resetDb, signIn } from '../helpers';

let owner: TestAgent;
let admin: TestAgent;
let analyst: TestAgent;
let outsider: TestAgent;
let wsId: string;
let otherWsId: string;

const today = () => formatInTimeZone(new Date(), 'UTC', 'yyyy-MM-dd');
const daysAgo = (n: number) => formatInTimeZone(new Date(Date.now() - n * 86_400_000), 'UTC', 'yyyy-MM-dd');

beforeAll(async () => {
  await resetDb();
  const o = await createUser('owner@example.com', 'Olive Owner');
  const ad = await createUser('admin@example.com', 'Adam Admin');
  const an = await createUser('analyst@example.com', 'Ana Analyst');
  const out = await createUser('outsider@example.com', 'Otto Outsider');
  wsId = (
    await createWorkspace('Ledger Co', [
      { userId: o.id, role: 'owner' },
      { userId: ad.id, role: 'admin' },
      { userId: an.id, role: 'analyst' },
    ])
  ).id;
  otherWsId = (await createWorkspace('Other Co', [{ userId: out.id, role: 'owner' }])).id;
  owner = await signIn('owner@example.com');
  admin = await signIn('admin@example.com');
  analyst = await signIn('analyst@example.com');
  outsider = await signIn('outsider@example.com');
});

const ws = (agent: TestAgent, workspaceId = wsId) => ({
  get: (path: string) => agent.get(`${API}${path}`).set('X-Workspace-Id', workspaceId),
  post: (path: string, body: object) =>
    agent.post(`${API}${path}`).set(CSRF).set('X-Workspace-Id', workspaceId).send(body),
  put: (path: string, body: object) =>
    agent.put(`${API}${path}`).set(CSRF).set('X-Workspace-Id', workspaceId).send(body),
  del: (path: string) => agent.delete(`${API}${path}`).set(CSRF).set('X-Workspace-Id', workspaceId),
});

const baseSale = () => ({
  orderDate: daysAgo(2),
  customerName: 'Wanda Walk-in',
  status: 'paid',
  channel: 'online_store',
  lines: [
    { productName: 'Hand-thrown Bowl', category: 'Ceramics', quantity: 3, unitPrice: '0.10' },
    { productName: 'Glaze Sample', category: 'Ceramics', quantity: 1, unitPrice: '0.2' },
  ],
});

describe('POST /orders (record a sale)', () => {
  it('creates the sale, customer, category and products with exact totals', async () => {
    const res = await ws(owner).post('/orders', { ...baseSale(), notes: 'Paid in cash at the market stall' });
    expect(res.status).toBe(201);
    const sale = res.body.data;
    expect(sale).toMatchObject({
      status: 'paid',
      channel: 'online_store',
      currency: 'USD',
      source: 'manual',
      notes: 'Paid in cash at the market stall',
      subtotal: '0.50',
      total: '0.50',
      customer: { name: 'Wanda Walk-in', email: null },
      createdBy: { name: 'Olive Owner' },
      importJob: null,
    });
    expect(sale.reference).toMatch(/^S-\d{6}-[2-9A-HJKMNP-Z]{4}$/);
    expect(sale.items.map((i: { productName: string; lineTotal: string }) => [i.productName, i.lineTotal])).toEqual([
      ['Hand-thrown Bowl', '0.30'],
      ['Glaze Sample', '0.20'],
    ]);
    // A past date without a time is placed at noon in the workspace timezone.
    expect(sale.orderDate).toBe(`${daysAgo(2)}T12:00:00.000Z`);

    const audit = await prisma.auditLog.findFirst({ where: { workspaceId: wsId, action: 'order.created' } });
    expect(audit?.entityId).toBe(sale.id);
  });

  it('shows up on the dashboard and in reports straight away', async () => {
    const created = await ws(owner).post('/orders', {
      ...baseSale(),
      reference: 'CASH-0001',
      orderDate: today(),
      lines: [{ productName: 'Studio Mug', category: 'Ceramics', quantity: 2, unitPrice: '12.50' }],
    });
    expect(created.status).toBe(201);

    const summary = await ws(owner).get('/dashboard/summary?preset=last_7_days&compare=false');
    expect(Number(summary.body.data.metrics.totalRevenue.value)).toBeGreaterThanOrEqual(25);

    const report = await ws(owner).get('/reports/orders?q=CASH-0001');
    expect(report.body.data.items).toHaveLength(1);
    expect(report.body.data.items[0]).toMatchObject({ reference: 'CASH-0001', source: 'manual', total: '25.00' });
  });

  it('reuses an existing customer (by email) and product (by id), keeping the price entered', async () => {
    const product = await prisma.product.findFirstOrThrow({ where: { workspaceId: wsId, name: 'Studio Mug' } });
    const first = await ws(owner).post('/orders', {
      ...baseSale(),
      customerName: 'Rita Regular',
      customerEmail: 'Rita@Example.com',
      lines: [{ productId: product.id, quantity: 1, unitPrice: '11.00' }],
    });
    expect(first.status).toBe(201);
    const second = await ws(owner).post('/orders', {
      ...baseSale(),
      customerName: 'R. Regular',
      customerEmail: 'rita@example.com',
      lines: [{ productId: product.id, quantity: 1, unitPrice: '9.99' }],
    });
    expect(second.body.data.customer.id).toBe(first.body.data.customer.id);
    expect(second.body.data.items[0]).toMatchObject({ productId: product.id, unitPrice: '9.99' });
    expect(await prisma.customer.count({ where: { workspaceId: wsId, email: 'rita@example.com' } })).toBe(1);

    const byId = await ws(owner).post('/orders', {
      ...baseSale(),
      customerName: undefined,
      customerId: first.body.data.customer.id,
      lines: [{ productId: product.id, quantity: 1, unitPrice: '12.50' }],
    });
    expect(byId.body.data.customer.name).toBe('Rita Regular');
  });

  it('lets an analyst record a sale', async () => {
    const res = await ws(analyst).post('/orders', baseSale());
    expect(res.status).toBe(201);
    expect(res.body.data.createdBy.name).toBe('Ana Analyst');
  });

  it('validates input with field errors', async () => {
    const res = await ws(owner).post('/orders', {
      orderDate: '2026-02-30',
      status: 'shipped',
      channel: 'online_store',
      lines: [{ productName: 'No Category', quantity: 0, unitPrice: '1.999' }],
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fieldErrors).sort()).toEqual(
      ['customerName', 'lines.0.category', 'lines.0.quantity', 'lines.0.unitPrice', 'orderDate', 'status'].sort(),
    );

    const empty = await ws(owner).post('/orders', { ...baseSale(), lines: [] });
    expect(empty.body.error.fieldErrors.lines).toEqual(['Add at least one product']);
  });

  it('rejects dates and times in the future', async () => {
    const tomorrow = formatInTimeZone(new Date(Date.now() + 86_400_000), 'UTC', 'yyyy-MM-dd');
    const future = await ws(owner).post('/orders', { ...baseSale(), orderDate: tomorrow });
    expect(future.status).toBe(400);
    expect(future.body.error.fieldErrors.orderDate).toBeDefined();
  });

  it('rejects a duplicate reference', async () => {
    const res = await ws(owner).post('/orders', { ...baseSale(), reference: 'CASH-0001' });
    expect(res.status).toBe(400);
    expect(res.body.error.fieldErrors.reference[0]).toMatch(/already used/);
  });

  it('will not silently move an existing product to another category', async () => {
    const res = await ws(owner).post('/orders', {
      ...baseSale(),
      lines: [{ productName: 'studio mug', category: 'Kitchen', quantity: 1, unitPrice: '5.00' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fieldErrors['lines.0.category'][0]).toMatch(/already exists in category "Ceramics"/);
  });

  it('treats a typed name that matches an existing product (same category) as that product', async () => {
    const before = await prisma.product.count({ where: { workspaceId: wsId } });
    const res = await ws(owner).post('/orders', {
      ...baseSale(),
      lines: [{ productName: 'STUDIO MUG', category: 'ceramics', quantity: 1, unitPrice: '12.50' }],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.items[0].productName).toBe('Studio Mug');
    expect(await prisma.product.count({ where: { workspaceId: wsId } })).toBe(before);
  });
});

describe('PUT /orders/:id (edit a sale)', () => {
  it('replaces the lines, recalculates totals and keeps the reference when none is sent', async () => {
    const created = (await ws(owner).post('/orders', { ...baseSale(), reference: 'EDIT-1' })).body.data;
    const res = await ws(admin).put(`/orders/${created.id}`, {
      ...baseSale(),
      status: 'refunded',
      lines: [{ productName: 'Large Platter', category: 'Ceramics', quantity: 2, unitPrice: '45.00' }],
      expectedUpdatedAt: created.updatedAt,
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ reference: 'EDIT-1', status: 'refunded', total: '90.00' });
    expect(res.body.data.items).toHaveLength(1);
    expect(await prisma.orderItem.count({ where: { orderId: created.id } })).toBe(1);

    const audit = await prisma.auditLog.findFirst({ where: { action: 'order.updated', entityId: created.id } });
    expect(audit?.metadata).toMatchObject({ previousTotal: '0.50', total: '90.00' });
  });

  it('refuses a stale edit so one person cannot overwrite another', async () => {
    const created = (await ws(owner).post('/orders', baseSale())).body.data;
    const first = await ws(owner).put(`/orders/${created.id}`, {
      ...baseSale(),
      status: 'completed',
      expectedUpdatedAt: created.updatedAt,
    });
    expect(first.status).toBe(200);
    const second = await ws(admin).put(`/orders/${created.id}`, {
      ...baseSale(),
      status: 'cancelled',
      expectedUpdatedAt: created.updatedAt,
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('STALE_UPDATE');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.id } })).status).toBe('completed');
  });

  it('can edit an imported or seeded order too', async () => {
    const order = await createOrder(wsId, {
      date: new Date(Date.now() - 5 * 86_400_000).toISOString(),
      lines: [{ product: 'Seeded Vase', qty: 1, price: '30.00' }],
    });
    const res = await ws(owner).put(`/orders/${order.id}`, {
      ...baseSale(),
      lines: [{ productName: 'Seeded Vase', category: 'General', quantity: 2, unitPrice: '30.00' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ reference: order.reference, total: '60.00' });
  });
});

describe('DELETE /orders/:id', () => {
  it('is limited to owners and admins', async () => {
    const created = (await ws(owner).post('/orders', baseSale())).body.data;
    expect((await ws(analyst).del(`/orders/${created.id}`)).status).toBe(403);
    expect((await ws(admin).del(`/orders/${created.id}`)).status).toBe(204);
    expect((await ws(owner).get(`/orders/${created.id}`)).status).toBe(404);
    expect(await prisma.orderItem.count({ where: { orderId: created.id } })).toBe(0);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'order.deleted', entityId: created.id } });
    expect(audit?.metadata).toMatchObject({ reference: created.reference, total: '0.50', source: 'manual' });
  });
});

describe('tenancy', () => {
  it('hides other workspaces’ sales and catalogue entries', async () => {
    const mine = (await ws(owner).post('/orders', baseSale())).body.data;
    expect((await ws(outsider, otherWsId).get(`/orders/${mine.id}`)).status).toBe(404);
    expect((await ws(outsider, otherWsId).put(`/orders/${mine.id}`, baseSale())).status).toBe(404);
    expect((await ws(outsider, otherWsId).del(`/orders/${mine.id}`)).status).toBe(404);
    // Using this workspace's header without membership is also a 404.
    expect((await ws(outsider).get(`/orders/${mine.id}`)).status).toBe(404);

    const foreignProduct = await ws(outsider, otherWsId).post('/orders', {
      ...baseSale(),
      lines: [{ productId: mine.items[0].productId, quantity: 1, unitPrice: '1.00' }],
    });
    expect(foreignProduct.status).toBe(400);
    expect(foreignProduct.body.error.fieldErrors['lines.0.productId']).toBeDefined();

    const foreignCustomer = await ws(outsider, otherWsId).post('/orders', {
      ...baseSale(),
      customerName: undefined,
      customerId: mine.customer.id,
    });
    expect(foreignCustomer.status).toBe(400);
    expect(foreignCustomer.body.error.fieldErrors.customerId).toBeDefined();

    const products = await ws(outsider, otherWsId).get('/catalog/products?q=Studio');
    expect(products.body.data.map((p: { name: string }) => p.name)).not.toContain('Studio Mug');
  });
});

describe('catalog lookups', () => {
  it('searches customers by name or email and products by name or SKU', async () => {
    const customers = await ws(analyst).get('/catalog/customers?q=rita');
    expect(customers.status).toBe(200);
    expect(customers.body.data).toEqual([expect.objectContaining({ name: 'Rita Regular', email: 'rita@example.com' })]);

    const products = await ws(analyst).get('/catalog/products?q=mug');
    expect(products.body.data[0]).toMatchObject({
      name: 'Studio Mug',
      unitPrice: '12.50',
      category: { name: 'Ceramics' },
    });
    expect((await ws(analyst).get('/catalog/products?limit=500')).status).toBe(400);
  });
});

describe('saleInstant', () => {
  const now = new Date('2026-06-15T09:30:00Z');
  it('uses noon local time for past dates and the current moment for today', () => {
    expect(saleInstant('2026-06-10', undefined, 'America/New_York', now).toISOString()).toBe(
      '2026-06-10T16:00:00.000Z',
    );
    expect(saleInstant('2026-06-15', undefined, 'UTC', now)).toBe(now);
  });

  it('applies an explicit local time in the workspace timezone', () => {
    expect(saleInstant('2026-06-14', '23:15', 'Europe/London', now).toISOString()).toBe('2026-06-14T22:15:00.000Z');
  });

  it('rejects future days and future times', () => {
    expect(() => saleInstant('2026-06-16', undefined, 'UTC', now)).toThrow();
    expect(() => saleInstant('2026-06-15', '10:00', 'UTC', now)).toThrow();
    // Still the 14th in Los Angeles, so the 15th is in the future there.
    expect(() =>
      saleInstant('2026-06-15', undefined, 'America/Los_Angeles', new Date('2026-06-15T05:00:00Z')),
    ).toThrow();
  });
});
