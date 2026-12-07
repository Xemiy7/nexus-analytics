import {
  dashboardQuerySchema,
  trendQuerySchema,
  dateRangeQuerySchema,
  type ApiSuccess,
  type BreakdownsDto,
  type DashboardSummaryDto,
  type RevenueTrendDto,
} from '@nexus/shared';
import { Router } from 'express';
import { parse } from '../../lib/validate';
import { requirePermission, workspaceOf } from '../../middleware/auth';
import { resolveRange } from '../../services/dateRange';
import { getBreakdowns, getRevenueTrend, getSummary } from './dashboard.service';

export const dashboardRouter = Router();
dashboardRouter.use(requirePermission('viewData'));

dashboardRouter.get('/summary', async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(dashboardQuerySchema, req.query, 'Invalid date range.');
  const range = resolveRange(query, workspace.timezone);
  res.json({ data: await getSummary(workspace, range, query.compare) } satisfies ApiSuccess<DashboardSummaryDto>);
});

dashboardRouter.get('/revenue-trend', async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(trendQuerySchema, req.query, 'Invalid date range.');
  const range = resolveRange(query, workspace.timezone);
  res.json({
    data: await getRevenueTrend(workspace, range, query.granularity, query.compare),
  } satisfies ApiSuccess<RevenueTrendDto>);
});

dashboardRouter.get('/breakdowns', async (req, res) => {
  const workspace = workspaceOf(req);
  const query = parse(dateRangeQuerySchema, req.query, 'Invalid date range.');
  const range = resolveRange(query, workspace.timezone);
  res.json({ data: await getBreakdowns(workspace, range) } satisfies ApiSuccess<BreakdownsDto>);
});
