import {
  centsToDecimal,
  type CategoryDto,
  type Currency,
  type OrderRowDto,
  type OrdersReportDto,
  type ReportsQuery,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { decimalToCents } from '../../services/aggregate';
import { addDays } from '../../services/dateRange';
import { fromZonedTime } from 'date-fns-tz';

export type ReportFilters = Omit<ReportsQuery, 'page' | 'pageSize' | 'sort' | 'dir'>;

/**
 * Builds the WHERE clause for the orders report. Used by both the paginated report and the
 * CSV export, so an export always contains exactly what the user filtered on screen.
 * `workspaceId` always comes from verified membership, never from the query string.
 */
export function buildOrdersWhere(workspaceId: string, timezone: string, f: ReportFilters): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [{ workspaceId }];

  if (f.from || f.to) {
    and.push({
      orderDate: {
        ...(f.from ? { gte: fromZonedTime(`${f.from}T00:00:00`, timezone) } : {}),
        ...(f.to ? { lt: fromZonedTime(`${addDays(f.to, 1)}T00:00:00`, timezone) } : {}),
      },
    });
  }
  if (f.status.length) and.push({ status: { in: f.status } });
  if (f.channel.length) and.push({ channel: { in: f.channel } });
  if (f.categoryId) and.push({ items: { some: { product: { categoryId: f.categoryId } } } });
  if (f.q) {
    // MySQL's default collation (utf8mb4_0900_ai_ci) makes `contains` case-insensitive.
    and.push({
      OR: [
        { reference: { contains: f.q } },
        { customer: { name: { contains: f.q } } },
        { items: { some: { product: { name: { contains: f.q } } } } },
      ],
    });
  }
  return { AND: and };
}

/** Stable ordering: ties on the chosen field are broken by id in the same direction. */
export function buildOrderBy(
  sort: ReportsQuery['sort'],
  dir: ReportsQuery['dir'],
): Prisma.OrderOrderByWithRelationInput[] {
  return [{ [sort]: dir }, { id: dir }];
}

export const orderRowSelect = {
  id: true,
  reference: true,
  orderDate: true,
  status: true,
  channel: true,
  currency: true,
  total: true,
  source: true,
  customer: { select: { id: true, name: true, email: true } },
  items: { select: { quantity: true, product: { select: { name: true, category: { select: { name: true } } } } } },
} satisfies Prisma.OrderSelect;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderRowSelect }>;

export function toOrderRowDto(order: OrderRow): OrderRowDto {
  return {
    id: order.id,
    reference: order.reference,
    orderDate: order.orderDate.toISOString(),
    customer: order.customer,
    status: order.status,
    channel: order.channel,
    currency: order.currency as Currency,
    itemCount: order.items.reduce((sum, i) => sum + i.quantity, 0),
    categories: [...new Set(order.items.map((i) => i.product.category.name))].sort(),
    total: centsToDecimal(decimalToCents(order.total)),
    source: order.source,
  };
}

export async function getOrdersReport(
  workspace: { id: string; timezone: string; currency: Currency },
  query: ReportsQuery,
): Promise<OrdersReportDto> {
  const where = buildOrdersWhere(workspace.id, workspace.timezone, query);
  const [total, sum] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.aggregate({ where, _sum: { total: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, totalPages);
  const orders = await prisma.order.findMany({
    where,
    orderBy: buildOrderBy(query.sort, query.dir),
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
    select: orderRowSelect,
  });
  return {
    items: orders.map(toOrderRowDto),
    page,
    pageSize: query.pageSize,
    total,
    totalPages,
    filteredTotal: centsToDecimal(decimalToCents(sum._sum.total)),
    currency: workspace.currency,
  };
}

export async function listCategories(workspaceId: string): Promise<CategoryDto[]> {
  return prisma.category.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
}
