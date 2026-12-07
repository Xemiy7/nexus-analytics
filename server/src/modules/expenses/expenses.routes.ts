import {
  expenseInputSchema,
  expensesQuerySchema,
  type ApiSuccess,
  type ExpenseDto,
  type ExpensesPageDto,
} from '@nexus/shared';
import { Router, type Request } from 'express';
import { notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { parse } from '../../lib/validate';
import { authOf, requirePermission, workspaceOf } from '../../middleware/auth';
import {
  createExpense,
  deleteExpense,
  getExpense,
  listExpenses,
  streamExpensesCsv,
  updateExpense,
} from './expenses.service';

export const expensesRouter = Router();

const ID_PATTERN = /^[\w-]{1,40}$/;

function expenseIdOf(req: Request): string {
  const id = req.params.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw notFound('Expense not found.');
  return id;
}

expensesRouter.get('/', requirePermission('viewData'), async (req, res) => {
  const query = parse(expensesQuerySchema, req.query, 'Invalid expense filters.');
  res.json({ data: await listExpenses(workspaceOf(req), query) } satisfies ApiSuccess<ExpensesPageDto>);
});

// Declared before `/:id` so "export.csv" is never read as an id.
expensesRouter.get('/export.csv', requirePermission('exportData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(expensesQuerySchema, req.query, 'Invalid expense filters.');
  const { page: _page, pageSize: _pageSize, ...filters } = query;
  await prisma.auditLog.create({
    data: {
      workspaceId: workspace.id,
      userId: authOf(req).user.id,
      action: 'expenses.exported',
      entityType: 'expense',
      metadata: { filters },
    },
  });
  await streamExpensesCsv(res, workspace, query);
});

expensesRouter.get('/:id', requirePermission('viewData'), async (req, res) => {
  res.json({ data: await getExpense(workspaceOf(req).id, expenseIdOf(req)) } satisfies ApiSuccess<ExpenseDto>);
});

expensesRouter.post('/', requirePermission('recordExpenses'), async (req, res) => {
  const expense = parse(expenseInputSchema, req.body);
  const created = await createExpense(workspaceOf(req), authOf(req).user.id, expense);
  res.status(201).json({ data: created } satisfies ApiSuccess<ExpenseDto>);
});

expensesRouter.put('/:id', requirePermission('recordExpenses'), async (req, res) => {
  const id = expenseIdOf(req);
  const expense = parse(expenseInputSchema, req.body);
  res.json({
    data: await updateExpense(workspaceOf(req), authOf(req).user.id, id, expense),
  } satisfies ApiSuccess<ExpenseDto>);
});

expensesRouter.delete('/:id', requirePermission('deleteExpenses'), async (req, res) => {
  await deleteExpense(workspaceOf(req), authOf(req).user.id, expenseIdOf(req));
  res.status(204).end();
});
