import {
  catalogQuerySchema,
  centsToDecimal,
  type ApiSuccess,
  type CustomerOptionDto,
  type ProductOptionDto,
} from '@nexus/shared';
import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { parse } from '../../lib/validate';
import { requirePermission, workspaceOf } from '../../middleware/auth';
import { decimalToCents } from '../../services/aggregate';

/** Lookups that power the customer and product pickers on the sale form. */
export const catalogRouter = Router();

catalogRouter.get('/customers', requirePermission('viewData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const { q, limit } = parse(catalogQuerySchema, req.query, 'Invalid search.');
  const customers = await prisma.customer.findMany({
    where: {
      workspaceId: workspace.id,
      ...(q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] } : {}),
    },
    select: { id: true, name: true, email: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: limit,
  });
  res.json({ data: customers } satisfies ApiSuccess<CustomerOptionDto[]>);
});

catalogRouter.get('/products', requirePermission('viewData'), async (req, res) => {
  const workspace = workspaceOf(req);
  const { q, limit } = parse(catalogQuerySchema, req.query, 'Invalid search.');
  const products = await prisma.product.findMany({
    where: {
      workspaceId: workspace.id,
      active: true,
      ...(q ? { OR: [{ name: { contains: q } }, { sku: { contains: q } }] } : {}),
    },
    select: { id: true, name: true, sku: true, unitPrice: true, category: { select: { id: true, name: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: limit,
  });
  res.json({
    data: products.map((p) => ({ ...p, unitPrice: centsToDecimal(decimalToCents(p.unitPrice)) })),
  } satisfies ApiSuccess<ProductOptionDto[]>);
});
