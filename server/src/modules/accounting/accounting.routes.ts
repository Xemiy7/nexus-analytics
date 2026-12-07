import { profitLossQuerySchema, type ApiSuccess, type ProfitLossDto } from '@nexus/shared';
import { Router } from 'express';
import { parse } from '../../lib/validate';
import { requirePermission, workspaceOf } from '../../middleware/auth';
import { getProfitLoss } from './profitLoss.service';

export const accountingRouter = Router();

accountingRouter.get('/profit-loss', requirePermission('viewData'), async (req, res) => {
  const query = parse(profitLossQuerySchema, req.query, 'Invalid period.');
  res.json({ data: await getProfitLoss(workspaceOf(req), query) } satisfies ApiSuccess<ProfitLossDto>);
});
