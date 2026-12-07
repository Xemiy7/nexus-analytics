import { formatInTimeZone } from 'date-fns-tz';
import type TestAgent from 'supertest/lib/agent';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { resolvePnlPeriod } from '../../src/modules/accounting/profitLoss.service';
import { API, createOrder, createUser, createWorkspace, CSRF, resetDb, signIn } from '../helpers';

let owner: TestAgent;
let analyst: TestAgent;
let outsider: TestAgent;
let wsId: string;
let nyWsId: string;
let otherWsId: string;

const daysAgo = (n: number) => formatInTimeZone(new Date(Date.now() - n * 86_400_000), 'UTC', 'yyyy-MM-dd');

beforeAll(async () => {
  await resetDb();
  const o = await createUser('owner@example.com', 'Olive Owner');
  const an = await createUser('analyst@example.com', 'Ana Analyst');
  const out = await createUser('outsider@example.com', 'Otto Outsider');
  wsId = (
    await createWorkspace('Ledger Co', [
      { userId: o.id, role: 'owner' },
      { userId: an.id, role: 'analyst' },
    ])
  ).id;
  nyWsId = (await createWorkspace('Books NY', [{ userId: o.id, role: 'owner' }], { timezone: 'America/New_York' })).id;
  otherWsId = (await createWorkspace('Other Co', [{ userId: out.id, role: 'owner' }])).id;
  owner = await signIn('owner@example.com');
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

const baseExpense = () => ({
  spentOn: daysAgo(3),
  category: 'rent',
  description: 'Studio rent',
  vendor: 'Harlow Street Properties',
  amount: '1200.5',
});

describe('expenses CRUD', () => {
  it('records an expense with an exact amount, the workspace currency and an audit entry', async () => {
    const res = await ws(owner).post('/expenses', { ...baseExpense(), notes: 'Paid by transfer' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      spentOn: daysAgo(3),
      category: 'rent',
      description: 'Studio rent',
      vendor: 'Harlow Street Properties',
      amount: '1200.50',
      currency: 'USD',
      notes: 'Paid by transfer',
      createdBy: { name: 'Olive Owner' },
    });
    const audit = await prisma.auditLog.findFirst({ where: { action: 'expense.created', entityId: res.body.data.id } });
    expect(audit).not.toBeNull();
  });

  it('lets analysts record expenses but not delete them', async () => {
    const created = await ws(analyst).post('/expenses', { ...baseExpense(), description: 'Printer paper' });
    expect(created.status).toBe(201);
    const del = await ws(analyst).del(`/expenses/${created.body.data.id}`);
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects invalid fields with field errors', async () => {
    const res = await ws(owner).post('/expenses', {
      spentOn: '2026-02-30',
      category: 'yachts',
      description: '  ',
      amount: '0',
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fieldErrors).sort()).toEqual(['amount', 'category', 'description', 'spentOn']);
  });

  it('rejects amounts with more than two decimals and future dates', async () => {
    const tooPrecise = await ws(owner).post('/expenses', { ...baseExpense(), amount: '10.005' });
    expect(tooPrecise.status).toBe(400);
    expect(tooPrecise.body.error.fieldErrors.amount).toBeDefined();
    const future = await ws(owner).post('/expenses', { ...baseExpense(), spentOn: daysAgo(-2) });
    expect(future.status).toBe(400);
    expect(future.body.error.fieldErrors.spentOn).toEqual(['The expense date cannot be in the future.']);
  });

  it('updates with optimistic concurrency and refuses a stale edit', async () => {
    const created = (await ws(owner).post('/expenses', baseExpense())).body.data;
    const updated = await ws(owner).put(`/expenses/${created.id}`, {
      ...baseExpense(),
      amount: '1300',
      expectedUpdatedAt: created.updatedAt,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.amount).toBe('1300.00');

    const stale = await ws(owner).put(`/expenses/${created.id}`, {
      ...baseExpense(),
      amount: '1400',
      expectedUpdatedAt: created.updatedAt,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('STALE_UPDATE');
    expect((await ws(owner).get(`/expenses/${created.id}`)).body.data.amount).toBe('1300.00');
  });

  it('deletes an expense for owners and records it in the audit log', async () => {
    const created = (await ws(owner).post('/expenses', baseExpense())).body.data;
    const del = await ws(owner).del(`/expenses/${created.id}`);
    expect(del.status).toBe(204);
    expect((await ws(owner).get(`/expenses/${created.id}`)).status).toBe(404);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'expense.deleted', entityId: created.id } });
    expect(audit?.metadata).toMatchObject({ amount: '1200.50', category: 'rent' });
  });

  it('never exposes or changes another workspace’s expenses', async () => {
    const created = (await ws(owner).post('/expenses', baseExpense())).body.data;
    expect((await ws(outsider, otherWsId).get(`/expenses/${created.id}`)).status).toBe(404);
    expect((await ws(outsider, otherWsId).put(`/expenses/${created.id}`, baseExpense())).status).toBe(404);
    expect((await ws(outsider, otherWsId).del(`/expenses/${created.id}`)).status).toBe(404);
    expect((await ws(outsider).get('/expenses')).status).toBe(404);
    const list = (await ws(outsider, otherWsId).get('/expenses')).body.data;
    expect(list.total).toBe(0);
  });
});

describe('GET /expenses (ledger)', () => {
  let ledgerWs: string;
  beforeAll(async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@example.com' } });
    ledgerWs = (await createWorkspace('Ledger Only', [{ userId: user.id, role: 'owner' }])).id;
    const rows = [
      ['2026-01-05', 'marketing', 'Search ads', 'Lumen Ads', '250.00'],
      ['2026-01-20', 'software', 'Accounting software', 'Ledgerleaf', '32.00'],
      ['2026-02-02', 'marketing', 'Social campaign', 'Sparrowline', '180.25'],
      ['2026-02-14', 'shipping', 'Courier', 'Parcelwing', '75.10'],
    ] as const;
    for (const [spentOn, category, description, vendor, amount] of rows) {
      await ws(owner, ledgerWs).post('/expenses', { spentOn, category, description, vendor, amount });
    }
    await ws(owner, ledgerWs).post('/expenses', {
      spentOn: '2026-02-20',
      category: 'other',
      description: '=SUM(A1:A9)',
      amount: '1.00',
    });
  });

  it('filters by category and date range and totals every match', async () => {
    const res = await ws(owner, ledgerWs).get('/expenses?category=marketing&from=2026-01-01&to=2026-02-28');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.filteredTotal).toBe('430.25');
    const byDate = await ws(owner, ledgerWs).get('/expenses?from=2026-02-01&to=2026-02-14');
    expect(byDate.body.data.items.map((e: { description: string }) => e.description)).toEqual([
      'Courier',
      'Social campaign',
    ]);
  });

  it('searches description and vendor case-insensitively, sorts by amount and paginates', async () => {
    const search = await ws(owner, ledgerWs).get('/expenses?q=LEDGERLEAF');
    expect(search.body.data.items).toHaveLength(1);
    const sorted = await ws(owner, ledgerWs).get('/expenses?sort=amount&dir=desc&pageSize=2&page=1');
    expect(sorted.body.data.items.map((e: { amount: string }) => e.amount)).toEqual(['250.00', '180.25']);
    expect(sorted.body.data.totalPages).toBe(3);
    expect(sorted.body.data.filteredTotal).toBe('538.35');
  });

  it('rejects bad filters', async () => {
    expect((await ws(owner, ledgerWs).get('/expenses?category=yachts')).status).toBe(400);
    expect((await ws(owner, ledgerWs).get('/expenses?from=2026-03-01&to=2026-01-01')).status).toBe(400);
  });

  it('exports the filtered ledger as escaped CSV', async () => {
    const res = await ws(owner, ledgerWs).get('/expenses/export.csv?from=2026-02-01');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe('date,category,description,vendor,currency,amount,notes,recorded_by');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain("'=SUM(A1:A9)");
    expect(lines.some((l) => l.startsWith('2026-02-02,Marketing & ads,Social campaign,Sparrowline,USD,180.25'))).toBe(
      true,
    );
  });
});

describe('GET /accounting/profit-loss', () => {
  beforeAll(async () => {
    // Workspace in New York: 2026-03-01T03:00Z is still 28 February locally.
    await createOrder(nyWsId, { date: '2026-01-15T15:00:00Z', lines: [{ product: 'Mug', qty: 4, price: '25.00' }] });
    await createOrder(nyWsId, { date: '2026-03-01T03:00:00Z', lines: [{ product: 'Mug', qty: 2, price: '25.00' }] });
    await createOrder(nyWsId, {
      date: '2026-02-10T15:00:00Z',
      status: 'refunded',
      lines: [{ product: 'Mug', qty: 10, price: '25.00' }],
    });
    await createOrder(nyWsId, { date: '2026-03-10T15:00:00Z', lines: [{ product: 'Mug', qty: 1, price: '0.10' }] });
    const expenses = [
      ['2026-01-31', 'rent', '60.00'],
      ['2026-02-28', 'cost_of_goods', '20.00'],
      ['2026-02-01', 'rent', '60.00'],
      ['2026-03-05', 'marketing', '0.20'],
      ['2025-12-31', 'rent', '999.00'],
    ] as const;
    for (const [spentOn, category, amount] of expenses) {
      await ws(owner, nyWsId).post('/expenses', { spentOn, category, description: 'Test cost', amount });
    }
  });

  it('nets income against expenses per month in the workspace timezone', async () => {
    const res = await ws(owner, nyWsId).get('/accounting/profit-loss?from=2026-01&to=2026-03');
    expect(res.status).toBe(200);
    const pnl = res.body.data;
    expect(pnl.months).toEqual([
      { month: '2026-01', label: 'Jan 2026', income: '100.00', expenses: '60.00', net: '40.00' },
      { month: '2026-02', label: 'Feb 2026', income: '50.00', expenses: '80.00', net: '-30.00' },
      { month: '2026-03', label: 'Mar 2026', income: '0.10', expenses: '0.20', net: '-0.10' },
    ]);
    expect(pnl.totals).toMatchObject({ income: '150.10', expenses: '140.20', net: '9.90', sales: 3 });
    expect(pnl.totals.margin).toBeCloseTo(990 / 15010, 10);
    expect(pnl.expensesByCategory.map((c: { category: string; amount: string }) => [c.category, c.amount])).toEqual([
      ['rent', '120.00'],
      ['cost_of_goods', '20.00'],
      ['marketing', '0.20'],
    ]);
    expect(pnl.currency).toBe('USD');
  });

  it('reports a null margin and zero months when there is nothing recorded', async () => {
    const res = await ws(owner, nyWsId).get('/accounting/profit-loss?from=2024-01&to=2024-02');
    expect(res.body.data.totals).toEqual({ income: '0.00', expenses: '0.00', net: '0.00', margin: null, sales: 0 });
    expect(res.body.data.months).toHaveLength(2);
    expect(res.body.data.expensesByCategory).toEqual([]);
  });

  it('defaults to the 12 months ending this month and validates the period', async () => {
    const res = await ws(owner, nyWsId).get('/accounting/profit-loss');
    expect(res.status).toBe(200);
    expect(res.body.data.months).toHaveLength(12);
    expect(res.body.data.to).toBe(formatInTimeZone(new Date(), 'America/New_York', 'yyyy-MM'));
    expect((await ws(owner, nyWsId).get('/accounting/profit-loss?from=2026-05&to=2026-01')).status).toBe(400);
    expect((await ws(owner, nyWsId).get('/accounting/profit-loss?from=2023-01&to=2026-01')).status).toBe(400);
    expect((await ws(owner, nyWsId).get('/accounting/profit-loss?from=2026-13')).status).toBe(400);
  });

  it('is scoped to the workspace', async () => {
    const res = await ws(outsider, otherWsId).get('/accounting/profit-loss?from=2026-01&to=2026-03');
    expect(res.body.data.totals.income).toBe('0.00');
    expect((await ws(outsider, nyWsId).get('/accounting/profit-loss')).status).toBe(404);
  });
});

describe('resolvePnlPeriod', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  it('fills in either end and crosses year boundaries', () => {
    expect(resolvePnlPeriod({}, 'UTC', now)).toMatchObject({ from: '2026-01', to: '2026-12' });
    expect(resolvePnlPeriod({ to: '2026-02' }, 'UTC', now)).toMatchObject({ from: '2025-03', to: '2026-02' });
    expect(resolvePnlPeriod({ from: '2025-11' }, 'UTC', now).months).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
    ]);
  });
  it('uses the workspace timezone for the current month', () => {
    // 2027-01-01T02:00Z is still 31 December in New York.
    expect(resolvePnlPeriod({}, 'America/New_York', new Date('2027-01-01T02:00:00Z')).to).toBe('2026-12');
  });
});
