import {
  centsToDecimal,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  monthsBetweenInclusive,
  safeRatio,
  type Currency,
  type ExpenseCategory,
  type ProfitLossDto,
  type ProfitLossQuery,
} from '@nexus/shared';
import { badRequest } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { decimalToCents } from '../../services/aggregate';
import { bucketLabel, localDateOf, todayIn, toQueryRange } from '../../services/dateRange';
import { qualifyingOrdersWhere } from '../dashboard/dashboard.service';

export interface PnlWorkspace {
  id: string;
  currency: Currency;
  timezone: string;
}

/** Statement length when no period is given: the 12 months ending with the current month. */
export const DEFAULT_PNL_MONTHS = 12;

function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Resolves the statement period, defaulting either end relative to the current month. */
export function resolvePnlPeriod(query: ProfitLossQuery, timezone: string, now = new Date()) {
  const currentMonth = todayIn(timezone, now).slice(0, 7);
  const to = query.to ?? (query.from ? addMonths(query.from, DEFAULT_PNL_MONTHS - 1) : currentMonth);
  const from = query.from ?? addMonths(to, -(DEFAULT_PNL_MONTHS - 1));
  const months = monthsBetweenInclusive(from, to);
  if (months < 1) throw badRequest('The end month must be on or after the start month.');
  const list = Array.from({ length: months }, (_, i) => addMonths(from, i));
  return { from, to, months: list };
}

/**
 * Profit & Loss by month. Income uses exactly the dashboard's definition of revenue (qualifying
 * orders, bucketed by their local date in the workspace timezone); expenses are bucketed by their
 * calendar date. All sums are integer cents.
 */
export async function getProfitLoss(workspace: PnlWorkspace, query: ProfitLossQuery): Promise<ProfitLossDto> {
  const period = resolvePnlPeriod(query, workspace.timezone);
  const firstDay = `${period.from}-01`;
  const lastDay = lastDayOf(period.to);
  const range = toQueryRange({
    preset: 'custom',
    from: firstDay,
    to: lastDay,
    days: 0,
    timezone: workspace.timezone,
  });

  const [orders, expenses] = await Promise.all([
    prisma.order.findMany({
      where: qualifyingOrdersWhere(workspace.id, range),
      select: { orderDate: true, total: true },
    }),
    prisma.expense.findMany({
      where: {
        workspaceId: workspace.id,
        spentOn: { gte: new Date(`${firstDay}T00:00:00.000Z`), lte: new Date(`${lastDay}T00:00:00.000Z`) },
      },
      select: { spentOn: true, amount: true, category: true },
    }),
  ]);

  const income = new Map(period.months.map((m) => [m, 0]));
  const spent = new Map(period.months.map((m) => [m, 0]));
  const byCategory = new Map<ExpenseCategory, number>();

  for (const order of orders) {
    const month = localDateOf(order.orderDate, workspace.timezone).slice(0, 7);
    if (income.has(month)) income.set(month, income.get(month)! + decimalToCents(order.total));
  }
  for (const expense of expenses) {
    const month = expense.spentOn.toISOString().slice(0, 7);
    if (!spent.has(month)) continue;
    const cents = decimalToCents(expense.amount);
    spent.set(month, spent.get(month)! + cents);
    const category = expense.category as ExpenseCategory;
    byCategory.set(category, (byCategory.get(category) ?? 0) + cents);
  }

  const incomeTotal = [...income.values()].reduce((a, b) => a + b, 0);
  const expenseTotal = [...spent.values()].reduce((a, b) => a + b, 0);
  const net = incomeTotal - expenseTotal;

  return {
    from: period.from,
    to: period.to,
    timezone: workspace.timezone,
    currency: workspace.currency,
    months: period.months.map((month) => ({
      month,
      label: bucketLabel(`${month}-01`, 'month'),
      income: centsToDecimal(income.get(month)!),
      expenses: centsToDecimal(spent.get(month)!),
      net: centsToDecimal(income.get(month)! - spent.get(month)!),
    })),
    totals: {
      income: centsToDecimal(incomeTotal),
      expenses: centsToDecimal(expenseTotal),
      net: centsToDecimal(net),
      margin: safeRatio(net, incomeTotal),
      sales: orders.length,
    },
    // Fixed category order (largest first), so colours and rows stay put between periods.
    expensesByCategory: EXPENSE_CATEGORIES.filter((c) => byCategory.has(c))
      .map((category) => ({
        category,
        label: EXPENSE_CATEGORY_LABELS[category],
        amount: centsToDecimal(byCategory.get(category)!),
        share: safeRatio(byCategory.get(category)!, expenseTotal) ?? 0,
        cents: byCategory.get(category)!,
      }))
      .sort((a, b) => b.cents - a.cents)
      .map(({ cents: _cents, ...rest }) => rest),
    generatedAt: new Date().toISOString(),
  };
}
