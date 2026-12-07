import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { API, createOrder, createUser, createWorkspace, resetDb, signIn } from '../helpers';

/**
 * A small, hand-calculated dataset. Range under test: 2026-06-01..2026-06-10 (UTC workspace);
 * comparison period: 2026-05-22..2026-05-31.
 *
 *   #  date        status      channel       customer  lines                        total   qualifies
 *   1  06-02       completed   online_store  Ann       Mug 2×10.00, Lamp 1×30.00     50.00   yes
 *   2  06-03       paid        mobile_app    Ben       Mug 1×10.00                   10.00   yes
 *   3  06-05       processing  marketplace   Ann       Lamp 1×30.00                  30.00   yes
 *   4  06-06       pending     online_store  Cy        Lamp ×                       100.00   no (unpaid)
 *   5  06-07       cancelled   online_store  Cy                                      40.00   no
 *   6  06-08       refunded    wholesale     Dee                                     70.00   no
 *   7  06-10 23:59 completed   wholesale     Dee       Sofa 1×0.10, Chair 1×0.20      0.30   yes (edge of range)
 *   8  06-11 00:00 completed   online_store  Ann                                      5.00   no (outside range)
 *   P  05-25       completed   online_store  Ann       Mug 1×45.15                   45.15   previous period
 */
const RANGE = { preset: 'custom', from: '2026-06-01', to: '2026-06-10' };
let agent: TestAgent;
let wsId: string;

beforeAll(async () => {
  await resetDb();
  const user = await createUser('owner@example.com');
  const ws = await createWorkspace('Calc Co', [{ userId: user.id, role: 'owner' }]);
  wsId = ws.id;
  const o = (
    date: string,
    status: string,
    channel: string,
    customer: string,
    lines: Array<[string, string, number, string]>,
  ) =>
    createOrder(ws.id, {
      date,
      status: status as never,
      channel: channel as never,
      customer,
      lines: lines.map(([product, category, qty, price]) => ({ product, category, qty, price })),
    });

  await o('2026-06-02T10:00:00Z', 'completed', 'online_store', 'Ann', [
    ['Mug', 'Kitchen', 2, '10.00'],
    ['Lamp', 'Lighting', 1, '30.00'],
  ]);
  await o('2026-06-03T10:00:00Z', 'paid', 'mobile_app', 'Ben', [['Mug', 'Kitchen', 1, '10.00']]);
  await o('2026-06-05T10:00:00Z', 'processing', 'marketplace', 'Ann', [['Lamp', 'Lighting', 1, '30.00']]);
  await o('2026-06-06T10:00:00Z', 'pending', 'online_store', 'Cy', [['Lamp', 'Lighting', 1, '100.00']]);
  await o('2026-06-07T10:00:00Z', 'cancelled', 'online_store', 'Cy', [['Mug', 'Kitchen', 4, '10.00']]);
  await o('2026-06-08T10:00:00Z', 'refunded', 'wholesale', 'Dee', [['Mug', 'Kitchen', 7, '10.00']]);
  await o('2026-06-10T23:59:59Z', 'completed', 'wholesale', 'Dee', [
    ['Sofa', 'Furniture', 1, '0.10'],
    ['Chair', 'Furniture', 1, '0.20'],
  ]);
  await o('2026-06-11T00:00:00Z', 'completed', 'online_store', 'Ann', [['Mug', 'Kitchen', 1, '5.00']]);
  await o('2026-05-25T10:00:00Z', 'completed', 'online_store', 'Ann', [['Mug', 'Kitchen', 1, '45.15']]);

  // 10 sessions per day in the range only → 100 sessions, 2 storefront orders → 2% conversion.
  await prisma.trafficDaily.createMany({
    data: Array.from({ length: 10 }, (_, i) => ({
      workspaceId: ws.id,
      date: new Date(`2026-06-${String(i + 1).padStart(2, '0')}T00:00:00Z`),
      sessions: 10,
    })),
  });
  agent = await signIn('owner@example.com');
});

const get = (path: string, query: Record<string, string> = {}) =>
  agent
    .get(`${API}${path}`)
    .query({ ...RANGE, ...query })
    .set('X-Workspace-Id', wsId);

describe('GET /dashboard/summary', () => {
  it('computes every metric from qualifying orders only', async () => {
    const res = await get('/dashboard/summary');
    expect(res.status).toBe(200);
    const { metrics, statusCounts, range, comparisonRange } = res.body.data;
    expect(range).toMatchObject({ from: '2026-06-01', to: '2026-06-10', days: 10 });
    expect(comparisonRange).toMatchObject({ from: '2026-05-22', to: '2026-05-31' });

    expect(metrics.totalRevenue.value).toBe('90.30'); // 50 + 10 + 30 + 0.30, decimal-exact
    expect(metrics.totalOrders.value).toBe(4);
    expect(metrics.activeCustomers.value).toBe(3); // Ann, Ben, Dee
    expect(metrics.averageOrderValue.value).toBe('22.58'); // 90.30 / 4 = 22.575 → half-up
    expect(metrics.conversionRate).toMatchObject({ value: 0.02, sessions: 100, storefrontOrders: 2 });

    expect(statusCounts).toEqual({ pending: 1, paid: 1, processing: 1, completed: 2, cancelled: 1, refunded: 1 });
  });

  it('compares with the preceding period of equal length', async () => {
    const { metrics } = (await get('/dashboard/summary')).body.data;
    expect(metrics.totalRevenue.comparison).toEqual({ previous: '45.15', change: 1, trend: 'up' });
    expect(metrics.totalOrders.comparison).toMatchObject({ previous: 1, change: 3 });
    expect(metrics.activeCustomers.comparison).toMatchObject({ previous: 1, change: 2 });
    // No sessions were recorded in the previous period, so there is nothing to compare against.
    expect(metrics.conversionRate.comparison).toBeNull();
  });

  it('omits comparisons when compare=false', async () => {
    const res = await get('/dashboard/summary', { compare: 'false' });
    expect(res.body.data.comparisonRange).toBeNull();
    expect(res.body.data.metrics.totalRevenue.comparison).toBeNull();
  });

  it('handles a period with no orders without NaN or Infinity', async () => {
    const res = await get('/dashboard/summary', { from: '2025-01-01', to: '2025-01-10' });
    const { metrics } = res.body.data;
    expect(metrics.totalRevenue).toEqual({
      value: '0.00',
      comparison: { previous: '0.00', change: null, trend: null },
    });
    expect(metrics.averageOrderValue.value).toBe('0.00');
    expect(metrics.conversionRate.value).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/NaN|Infinity/);
  });

  it('rejects invalid ranges', async () => {
    expect((await get('/dashboard/summary', { from: '2026-02-30' })).status).toBe(400);
    expect((await get('/dashboard/summary', { from: '2026-06-10', to: '2026-06-01' })).status).toBe(400);
    expect((await get('/dashboard/summary', { from: '2020-01-01', to: '2026-01-01' })).status).toBe(400);
    expect((await get('/dashboard/summary', { preset: 'last_year' })).status).toBe(400);
  });

  it('supports presets relative to today', async () => {
    const res = await agent
      .get(`${API}/dashboard/summary`)
      .query({ preset: 'last_7_days' })
      .set('X-Workspace-Id', wsId);
    expect(res.status).toBe(200);
    expect(res.body.data.range.days).toBe(7);
  });
});

describe('GET /dashboard/revenue-trend', () => {
  it('returns zero-filled daily buckets that sum to the summary revenue', async () => {
    const res = await get('/dashboard/revenue-trend', { granularity: 'day' });
    const points = res.body.data.points as Array<{ bucket: string; revenue: string; orders: number }>;
    expect(points).toHaveLength(10);
    expect(points[1]).toMatchObject({ bucket: '2026-06-02', revenue: '50.00', orders: 1 });
    expect(points[3]).toMatchObject({ bucket: '2026-06-04', revenue: '0.00', orders: 0 });
    const totalCents = points.reduce((s, p) => s + Math.round(Number(p.revenue) * 100), 0);
    expect(totalCents).toBe(9030);
  });

  it('aligns the comparison series by position', async () => {
    const res = await get('/dashboard/revenue-trend', { granularity: 'day', compare: 'true' });
    expect(res.body.data.points[3]).toMatchObject({ previousRevenue: '45.15', previousOrders: 1 }); // 05-25 ↔ 06-04
  });

  it('supports weekly and monthly granularity', async () => {
    const weekly = await get('/dashboard/revenue-trend', { granularity: 'week' });
    expect(weekly.body.data.points.map((p: { bucket: string }) => p.bucket)).toEqual(['2026-06-01', '2026-06-08']);
    const monthly = await get('/dashboard/revenue-trend', { granularity: 'month' });
    expect(monthly.body.data.points).toEqual([
      expect.objectContaining({ bucket: '2026-06-01', revenue: '90.30', orders: 4 }),
    ]);
    expect((await get('/dashboard/revenue-trend', { granularity: 'hour' })).status).toBe(400);
  });
});

describe('GET /dashboard/breakdowns', () => {
  it('splits qualifying revenue by channel and category consistently with the summary', async () => {
    const { byChannel, byCategory, topProducts } = (await get('/dashboard/breakdowns')).body.data;
    expect(byChannel.map((c: { key: string; revenue: string }) => [c.key, c.revenue])).toEqual([
      ['online_store', '50.00'],
      ['marketplace', '30.00'],
      ['mobile_app', '10.00'],
      ['wholesale', '0.30'],
    ]);
    expect(
      byCategory.map((c: { label: string; revenue: string; orders: number }) => [c.label, c.revenue, c.orders]),
    ).toEqual([
      ['Lighting', '60.00', 2],
      ['Kitchen', '30.00', 2],
      ['Furniture', '0.30', 1],
    ]);
    const shareSum = byChannel.reduce((s: number, c: { share: number }) => s + c.share, 0);
    expect(shareSum).toBeCloseTo(1, 10);
    expect(topProducts[0]).toMatchObject({ name: 'Lamp', unitsSold: 2, revenue: '60.00' });
    expect(topProducts[1]).toMatchObject({ name: 'Mug', unitsSold: 3, revenue: '30.00' });
  });

  it('returns empty breakdowns for an empty period', async () => {
    const res = await get('/dashboard/breakdowns', { from: '2025-01-01', to: '2025-01-10' });
    expect(res.body.data).toMatchObject({ byChannel: [], byCategory: [], topProducts: [] });
  });
});
