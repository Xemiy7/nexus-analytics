import { reportsQuerySchema, type ApiSuccess, type CategoryDto, type OrdersReportDto } from '@nexus/shared';
import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { parse } from '../../lib/validate';
import { requirePermission, workspaceOf } from '../../middleware/auth';
import { streamOrdersCsv } from './export.service';
import { getOrdersReport, listCategories } from './reports.service';

export const reportsRouter = Router();

reportsRouter.get('/orders', requirePermission('viewData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(reportsQuerySchema, req.query, 'Invalid report filters.');
  res.json({ data: await getOrdersReport(workspace, query) } satisfies ApiSuccess<OrdersReportDto>);
});

reportsRouter.get('/categories', requirePermission('viewData'), async (req, res) => {
  const workspace = workspaceOf(req);
  res.json({ data: await listCategories(workspace.id) } satisfies ApiSuccess<CategoryDto[]>);
});

export const exportsRouter = Router();

exportsRouter.get('/orders.csv', requirePermission('exportData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(reportsQuerySchema, req.query, 'Invalid report filters.');
  const { page: _page, pageSize: _pageSize, ...filters } = query;
  await prisma.auditLog.create({
    data: {
      workspaceId: workspace.id,
      userId: req.auth?.user.id ?? null,
      action: 'report.exported',
      entityType: 'order',
      metadata: { filters },
    },
  });
  await streamOrdersCsv(res, workspace, query);
});
