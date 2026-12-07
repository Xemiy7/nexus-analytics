import {
  centsToDecimal,
  EXPENSE_CATEGORY_LABELS,
  parseMoneyToCents,
  toCsvRow,
  type Currency,
  type ExpenseCategory,
  type ExpenseData,
  type ExpenseDto,
  type ExpensesPageDto,
  type ExpensesQuery,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { decimalToCents } from '../../services/aggregate';
import { todayIn } from '../../services/dateRange';
import { exportFilename, MAX_EXPORT_ROWS } from '../reports/export.service';

export interface ExpenseWorkspace {
  id: string;
  currency: Currency;
  timezone: string;
}

const expenseSelect = {
  id: true,
  spentOn: true,
  category: true,
  description: true,
  vendor: true,
  amount: true,
  currency: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.ExpenseSelect;

type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>;

/** `spentOn` is a DATE column; Prisma maps it to UTC midnight, so the ISO date part is the calendar day. */
const dateOnly = (date: string) => new Date(`${date}T00:00:00.000Z`);
const calendarDate = (value: Date) => value.toISOString().slice(0, 10);

function toDto(row: ExpenseRow): ExpenseDto {
  return {
    id: row.id,
    spentOn: calendarDate(row.spentOn),
    category: row.category as ExpenseCategory,
    description: row.description,
    vendor: row.vendor,
    amount: centsToDecimal(decimalToCents(row.amount)),
    currency: row.currency as Currency,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type ExpenseFilters = Omit<ExpensesQuery, 'page' | 'pageSize' | 'sort' | 'dir'>;

export function buildExpensesWhere(workspaceId: string, f: ExpenseFilters): Prisma.ExpenseWhereInput {
  return {
    workspaceId,
    ...(f.from || f.to
      ? { spentOn: { ...(f.from ? { gte: dateOnly(f.from) } : {}), ...(f.to ? { lte: dateOnly(f.to) } : {}) } }
      : {}),
    ...(f.category.length ? { category: { in: f.category } } : {}),
    // MySQL's default collation (utf8mb4_0900_ai_ci) makes `contains` case-insensitive.
    ...(f.q ? { OR: [{ description: { contains: f.q } }, { vendor: { contains: f.q } }] } : {}),
  };
}

function buildOrderBy(
  sort: ExpensesQuery['sort'],
  dir: ExpensesQuery['dir'],
): Prisma.ExpenseOrderByWithRelationInput[] {
  // The id tiebreaker keeps paging stable when many rows share a date or amount.
  const primary = sort === 'amount' ? { amount: dir } : { spentOn: dir };
  return [primary, { createdAt: dir }, { id: dir }];
}

export async function listExpenses(workspace: ExpenseWorkspace, query: ExpensesQuery): Promise<ExpensesPageDto> {
  const where = buildExpensesWhere(workspace.id, query);
  const [total, sum] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where, _sum: { amount: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, totalPages);
  const rows = await prisma.expense.findMany({
    where,
    orderBy: buildOrderBy(query.sort, query.dir),
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
    select: expenseSelect,
  });
  return {
    items: rows.map(toDto),
    page,
    pageSize: query.pageSize,
    total,
    totalPages,
    filteredTotal: centsToDecimal(decimalToCents(sum._sum.amount)),
    currency: workspace.currency,
  };
}

export async function getExpense(workspaceId: string, id: string): Promise<ExpenseDto> {
  const row = await prisma.expense.findFirst({ where: { id, workspaceId }, select: expenseSelect });
  if (!row) throw notFound('Expense not found.');
  return toDto(row);
}

/** Validates what the schema cannot: the date must not be in the future in the workspace timezone. */
function checkDate(spentOn: string, timezone: string, now = new Date()) {
  if (spentOn > todayIn(timezone, now)) {
    throw badRequest('Some fields need attention.', { spentOn: ['The expense date cannot be in the future.'] });
  }
}

function fieldsOf(expense: ExpenseData) {
  // The schema has already checked the amount, so the parse cannot fail here.
  const cents = parseMoneyToCents(expense.amount)!;
  return {
    spentOn: dateOnly(expense.spentOn),
    category: expense.category,
    description: expense.description,
    vendor: expense.vendor ?? null,
    amount: centsToDecimal(cents),
    notes: expense.notes ?? null,
  };
}

export async function createExpense(
  workspace: ExpenseWorkspace,
  userId: string,
  expense: ExpenseData,
): Promise<ExpenseDto> {
  checkDate(expense.spentOn, workspace.timezone);
  const data = fieldsOf(expense);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.expense.create({
      data: { ...data, workspaceId: workspace.id, currency: workspace.currency, createdById: userId },
      select: expenseSelect,
    });
    await tx.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId,
        action: 'expense.created',
        entityType: 'expense',
        entityId: created.id,
        metadata: { amount: data.amount, category: data.category },
      },
    });
    return created;
  });
  return toDto(row);
}

function staleUpdate() {
  return new AppError(
    409,
    'STALE_UPDATE',
    'This expense was changed by someone else after you opened it. Reload to see the latest version.',
  );
}

export async function updateExpense(
  workspace: ExpenseWorkspace,
  userId: string,
  id: string,
  expense: ExpenseData,
): Promise<ExpenseDto> {
  const existing = await prisma.expense.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { id: true, amount: true, updatedAt: true },
  });
  if (!existing) throw notFound('Expense not found.');
  if (expense.expectedUpdatedAt && expense.expectedUpdatedAt !== existing.updatedAt.toISOString()) {
    throw staleUpdate();
  }
  checkDate(expense.spentOn, workspace.timezone);
  const data = fieldsOf(expense);
  await prisma.$transaction(async (tx) => {
    // Guarded write: only succeeds if nobody saved this expense since we read it.
    const claimed = await tx.expense.updateMany({
      where: { id, workspaceId: workspace.id, updatedAt: existing.updatedAt },
      data,
    });
    if (claimed.count !== 1) throw staleUpdate();
    await tx.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId,
        action: 'expense.updated',
        entityType: 'expense',
        entityId: id,
        metadata: {
          previousAmount: centsToDecimal(decimalToCents(existing.amount)),
          amount: data.amount,
          category: data.category,
        },
      },
    });
  });
  return getExpense(workspace.id, id);
}

export async function deleteExpense(workspace: ExpenseWorkspace, userId: string, id: string): Promise<void> {
  const existing = await prisma.expense.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { id: true, amount: true, category: true, description: true },
  });
  if (!existing) throw notFound('Expense not found.');
  await prisma.$transaction([
    prisma.expense.delete({ where: { id } }),
    prisma.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId,
        action: 'expense.deleted',
        entityType: 'expense',
        entityId: id,
        metadata: {
          amount: centsToDecimal(decimalToCents(existing.amount)),
          category: existing.category,
          description: existing.description,
        },
      },
    }),
  ]);
}

const BATCH_SIZE = 1000;
const CSV_HEADER = ['date', 'category', 'description', 'vendor', 'currency', 'amount', 'notes', 'recorded_by'];

/** Streams the filtered expenses as CSV; every field is escaped against spreadsheet formula injection. */
export async function streamExpensesCsv(
  res: Response,
  workspace: ExpenseWorkspace,
  query: ExpensesQuery,
): Promise<void> {
  const where = buildExpensesWhere(workspace.id, query);
  const orderBy = buildOrderBy(query.sort, query.dir);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${exportFilename('expenses', new Date(), workspace.timezone)}"`,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.write('\uFEFF' + CSV_HEADER.join(',') + '\r\n');

  for (let skip = 0; skip < MAX_EXPORT_ROWS; skip += BATCH_SIZE) {
    const batch = await prisma.expense.findMany({
      where,
      orderBy,
      skip,
      take: Math.min(BATCH_SIZE, MAX_EXPORT_ROWS - skip),
      select: expenseSelect,
    });
    if (batch.length === 0) break;
    const chunk = batch
      .map(toDto)
      .map((e) =>
        toCsvRow([
          e.spentOn,
          EXPENSE_CATEGORY_LABELS[e.category],
          e.description,
          e.vendor,
          e.currency,
          e.amount,
          e.notes,
          e.createdBy?.name ?? null,
        ]),
      )
      .join('\r\n');
    res.write(chunk + '\r\n');
    if (batch.length < BATCH_SIZE) break;
  }
  res.end();
}
