import {
  CHANNEL_LABELS,
  ORDER_STATUSES,
  REVENUE_STATUSES,
  STOREFRONT_CHANNELS,
  averageCents,
  centsToDecimal,
  compare,
  safeRatio,
  type BreakdownsDto,
  type Currency,
  type DashboardSummaryDto,
  type Granularity,
  type OrderStatus,
  type ResolvedRange,
  type RevenueTrendDto,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildSeries, decimalToCents } from '../../services/aggregate';
import { bucketLabel, previousRange, type QueryRange } from '../../services/dateRange';

export interface WorkspaceContext {
  id: string;
  currency: Currency;
  timezone: string;
}

/**
 * THE definition of a qualifying (revenue-bearing) order. Every metric, chart and breakdown
 * derives from this filter, so they can never disagree with each other.
 */
export function qualifyingOrdersWhere(workspaceId: string, range: QueryRange): Prisma.OrderWhereInput {
  return {
    workspaceId,
    status: { in: [...REVENUE_STATUSES] },
    orderDate: { gte: range.startUtc, lt: range.endUtc },
  };
}

function publicRange(range: QueryRange): ResolvedRange {
  return { preset: range.preset, from: range.from, to: range.to, days: range.days, timezone: range.timezone };
}

/** TrafficDaily.date is a DATE column; Prisma maps it to UTC midnight. */
const dateOnly = (date: string) => new Date(`${date}T00:00:00.000Z`);

interface PeriodTotals {
  revenueCents: number;
  orders: number;
  customers: number;
  storefrontOrders: number;
  sessions: number;
}

async function periodTotals(workspaceId: string, range: QueryRange): Promise<PeriodTotals> {
  const where = qualifyingOrdersWhere(workspaceId, range);
  const [agg, customers, storefrontOrders, traffic] = await Promise.all([
    prisma.order.aggregate({ where, _sum: { total: true }, _count: { _all: true } }),
    prisma.order.findMany({ where, distinct: ['customerId'], select: { customerId: true } }),
    prisma.order.count({ where: { ...where, channel: { in: [...STOREFRONT_CHANNELS] } } }),
    prisma.trafficDaily.aggregate({
      where: { workspaceId, date: { gte: dateOnly(range.from), lte: dateOnly(range.to) } },
      _sum: { sessions: true },
    }),
  ]);
  return {
    revenueCents: decimalToCents(agg._sum.total),
    orders: agg._count._all,
    customers: customers.length,
    storefrontOrders,
    sessions: traffic._sum.sessions ?? 0,
  };
}

export async function getSummary(
  workspace: WorkspaceContext,
  range: QueryRange,
  withComparison: boolean,
): Promise<DashboardSummaryDto> {
  const prevRange = withComparison ? previousRange(range) : null;
  const [current, previous, statusGroups] = await Promise.all([
    periodTotals(workspace.id, range),
    prevRange ? periodTotals(workspace.id, prevRange) : Promise.resolve(null),
    prisma.order.groupBy({
      by: ['status'],
      where: { workspaceId: workspace.id, orderDate: { gte: range.startUtc, lt: range.endUtc } },
      _count: { _all: true },
    }),
  ]);

  const aov = averageCents(current.revenueCents, current.orders);
  const conversion = current.sessions > 0 ? safeRatio(current.storefrontOrders, current.sessions) : null;

  const statusCounts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const group of statusGroups) statusCounts[group.status] = group._count._all;

  const cmp = (cur: number, prev: number | null) => (previous && prev !== null ? compare(cur, prev) : null);
  // Money comparisons are computed on cents but reported in the metric's own unit (decimal string).
  const cmpMoney = (cur: number, prev: number | null) => {
    const result = cmp(cur, prev);
    return result && prev !== null ? { ...result, previous: centsToDecimal(prev) } : null;
  };
  const prevConversion =
    previous && previous.sessions > 0 ? safeRatio(previous.storefrontOrders, previous.sessions) : null;

  return {
    range: publicRange(range),
    comparisonRange: prevRange ? publicRange(prevRange) : null,
    currency: workspace.currency,
    metrics: {
      totalRevenue: {
        value: centsToDecimal(current.revenueCents),
        comparison: cmpMoney(current.revenueCents, previous?.revenueCents ?? null),
      },
      totalOrders: { value: current.orders, comparison: cmp(current.orders, previous?.orders ?? null) },
      activeCustomers: { value: current.customers, comparison: cmp(current.customers, previous?.customers ?? null) },
      averageOrderValue: {
        value: centsToDecimal(aov),
        comparison: cmpMoney(aov, previous ? averageCents(previous.revenueCents, previous.orders) : null),
      },
      conversionRate: {
        value: conversion,
        sessions: current.sessions,
        storefrontOrders: current.storefrontOrders,
        // Comparing against a period without session data would be meaningless.
        comparison: conversion !== null && prevConversion !== null ? compare(conversion, prevConversion) : null,
      },
    },
    statusCounts,
    generatedAt: new Date().toISOString(),
  };
}

async function seriesFor(workspaceId: string, range: QueryRange, granularity: Granularity) {
  const rows = await prisma.order.findMany({
    where: qualifyingOrdersWhere(workspaceId, range),
    select: { orderDate: true, total: true },
  });
  return buildSeries(
    rows.map((r) => ({ orderDate: r.orderDate, totalCents: decimalToCents(r.total) })),
    range,
    granularity,
  );
}

export async function getRevenueTrend(
  workspace: WorkspaceContext,
  range: QueryRange,
  granularity: Granularity,
  withComparison: boolean,
): Promise<RevenueTrendDto> {
  const [current, previous] = await Promise.all([
    seriesFor(workspace.id, range, granularity),
    withComparison ? seriesFor(workspace.id, previousRange(range), granularity) : Promise.resolve(null),
  ]);
  return {
    range: publicRange(range),
    granularity,
    currency: workspace.currency,
    points: current.map((point, i) => {
      // Previous-period points are aligned by position (day 1 vs day 1, week 1 vs week 1).
      const prev = previous?.[i];
      return {
        bucket: point.bucket,
        label: bucketLabel(point.bucket, granularity),
        revenue: centsToDecimal(point.revenueCents),
        orders: point.orders,
        ...(previous
          ? { previousRevenue: centsToDecimal(prev?.revenueCents ?? 0), previousOrders: prev?.orders ?? 0 }
          : {}),
      };
    }),
    generatedAt: new Date().toISOString(),
  };
}

const TOP_PRODUCTS = 5;

export async function getBreakdowns(workspace: WorkspaceContext, range: QueryRange): Promise<BreakdownsDto> {
  const where = qualifyingOrdersWhere(workspace.id, range);
  const [channelGroups, items] = await Promise.all([
    prisma.order.groupBy({ by: ['channel'], where, _sum: { total: true }, _count: { _all: true } }),
    prisma.orderItem.findMany({
      where: { order: where },
      select: {
        orderId: true,
        quantity: true,
        lineTotal: true,
        product: { select: { id: true, name: true, category: { select: { id: true, name: true } } } },
      },
    }),
  ]);

  const channelTotal = channelGroups.reduce((sum, g) => sum + decimalToCents(g._sum.total), 0);
  const byChannel = channelGroups
    .map((g) => {
      const cents = decimalToCents(g._sum.total);
      return {
        key: g.channel,
        label: CHANNEL_LABELS[g.channel],
        revenue: centsToDecimal(cents),
        orders: g._count._all,
        share: safeRatio(cents, channelTotal) ?? 0,
        cents,
      };
    })
    .sort((a, b) => b.cents - a.cents)
    .map(({ cents: _c, ...rest }) => rest);

  // One pass over qualifying order lines builds both the category and the product rollups.
  // Category order counts are distinct orders (an order spanning two categories counts in both).
  const categoryTotals = new Map<string, { label: string; cents: number; orderIds: Set<string> }>();
  const productTotals = new Map<string, { product: (typeof items)[number]['product']; cents: number; units: number }>();
  for (const item of items) {
    const cents = decimalToCents(item.lineTotal);
    const { category } = item.product;
    const cat = categoryTotals.get(category.id) ?? { label: category.name, cents: 0, orderIds: new Set<string>() };
    cat.cents += cents;
    cat.orderIds.add(item.orderId);
    categoryTotals.set(category.id, cat);

    const prod = productTotals.get(item.product.id) ?? { product: item.product, cents: 0, units: 0 };
    prod.cents += cents;
    prod.units += item.quantity;
    productTotals.set(item.product.id, prod);
  }

  const categoryTotal = [...categoryTotals.values()].reduce((sum, c) => sum + c.cents, 0);
  const byCategory = [...categoryTotals.entries()]
    .map(([key, c]) => ({
      key,
      label: c.label,
      revenue: centsToDecimal(c.cents),
      orders: c.orderIds.size,
      share: safeRatio(c.cents, categoryTotal) ?? 0,
      cents: c.cents,
    }))
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label))
    .map(({ cents: _c, ...rest }) => rest);

  const topProducts = [...productTotals.values()]
    .sort((a, b) => b.cents - a.cents || a.product.name.localeCompare(b.product.name))
    .slice(0, TOP_PRODUCTS)
    .map((r) => ({
      productId: r.product.id,
      name: r.product.name,
      category: r.product.category.name,
      unitsSold: r.units,
      revenue: centsToDecimal(r.cents),
    }));

  return {
    range: publicRange(range),
    currency: workspace.currency,
    byChannel,
    byCategory,
    topProducts,
    generatedAt: new Date().toISOString(),
  };
}
