import { saleInputSchema, type ApiSuccess, type OrderDetailDto } from '@nexus/shared';
import { Router, type Request } from 'express';
import { notFound } from '../../lib/errors';
import { parse } from '../../lib/validate';
import { authOf, requirePermission, workspaceOf } from '../../middleware/auth';
import { createSale, deleteSale, getOrder, updateSale } from './orders.service';

export const ordersRouter = Router();

const ID_PATTERN = /^[\w-]{1,40}$/;

function orderIdOf(req: Request): string {
  const id = req.params.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw notFound('Sale not found.');
  return id;
}

ordersRouter.get('/:id', requirePermission('viewData'), async (req, res) => {
  const workspace = workspaceOf(req);
  res.json({ data: await getOrder(workspace.id, orderIdOf(req)) } satisfies ApiSuccess<OrderDetailDto>);
});

ordersRouter.post('/', requirePermission('recordSales'), async (req, res) => {
  const workspace = workspaceOf(req);
  const sale = parse(saleInputSchema, req.body);
  const order = await createSale(workspace, authOf(req).user.id, sale);
  res.status(201).json({ data: order } satisfies ApiSuccess<OrderDetailDto>);
});

ordersRouter.put('/:id', requirePermission('recordSales'), async (req, res) => {
  const workspace = workspaceOf(req);
  const id = orderIdOf(req);
  const sale = parse(saleInputSchema, req.body);
  res.json({ data: await updateSale(workspace, authOf(req).user.id, id, sale) } satisfies ApiSuccess<OrderDetailDto>);
});

ordersRouter.delete('/:id', requirePermission('deleteSales'), async (req, res) => {
  const workspace = workspaceOf(req);
  await deleteSale(workspace, authOf(req).user.id, orderIdOf(req));
  res.status(204).end();
});
