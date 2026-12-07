import {
  centsToDecimal,
  lineTotalCents,
  MAX_MONEY_CENTS,
  parseMoneyToCents,
  type Currency,
  type OrderDetailDto,
  type SaleData,
} from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { randomInt } from 'node:crypto';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { decimalToCents } from '../../services/aggregate';

export interface SaleWorkspace {
  id: string;
  currency: Currency;
  timezone: string;
}

type Tx = Prisma.TransactionClient;

const detailInclude = {
  customer: { select: { id: true, name: true, email: true } },
  items: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    include: { product: { select: { id: true, name: true, sku: true, category: { select: { name: true } } } } },
  },
  importJob: { select: { id: true, filename: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.OrderInclude;

type OrderWithDetail = Prisma.OrderGetPayload<{ include: typeof detailInclude }>;

const money = (value: Prisma.Decimal) => centsToDecimal(decimalToCents(value));

function toDetailDto(order: OrderWithDetail): OrderDetailDto {
  return {
    id: order.id,
    reference: order.reference,
    orderDate: order.orderDate.toISOString(),
    status: order.status,
    channel: order.channel,
    currency: order.currency as Currency,
    source: order.source,
    notes: order.notes,
    customer: order.customer,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.product.id,
      productName: item.product.name,
      sku: item.product.sku,
      category: item.product.category.name,
      quantity: item.quantity,
      unitPrice: money(item.unitPrice),
      lineTotal: money(item.lineTotal),
    })),
    subtotal: money(order.subtotal),
    total: money(order.total),
    importJob: order.importJob,
    createdBy: order.createdBy,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

const fieldError = (field: string, message: string) =>
  badRequest('Some fields need attention.', { [field]: [message] });

export async function getOrder(workspaceId: string, orderId: string): Promise<OrderDetailDto> {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId }, include: detailInclude });
  if (!order) throw notFound('Sale not found.');
  return toDetailDto(order);
}

/**
 * Converts the form's calendar date (+ optional HH:MM) in the workspace timezone into an instant.
 * Without a time, past days use noon (so the sale never slides into a neighbouring day) and today
 * uses the current moment (so it is never in the future).
 */
export function saleInstant(date: string, time: string | undefined, timezone: string, now = new Date()): Date {
  const today = formatInTimeZone(now, timezone, 'yyyy-MM-dd');
  if (date > today) throw fieldError('orderDate', 'The sale date cannot be in the future.');
  if (!time) return date === today ? now : fromZonedTime(`${date}T12:00:00`, timezone);
  const instant = fromZonedTime(`${date}T${time}:00`, timezone);
  if (instant.getTime() > now.getTime() + 60_000)
    throw fieldError('orderTime', 'The sale time cannot be in the future.');
  return instant;
}

// Unambiguous characters for generated references (no 0/O, 1/I/L).
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function generatedReference(orderDate: Date, timezone: string): string {
  const suffix = Array.from({ length: 4 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join('');
  return `S-${formatInTimeZone(orderDate, timezone, 'yyMMdd')}-${suffix}`;
}

async function referenceTaken(tx: Tx, workspaceId: string, reference: string, exceptOrderId?: string) {
  const found = await tx.order.findFirst({
    where: { workspaceId, reference, ...(exceptOrderId ? { NOT: { id: exceptOrderId } } : {}) },
    select: { id: true },
  });
  return Boolean(found);
}

async function resolveReference(
  tx: Tx,
  workspace: SaleWorkspace,
  requested: string | undefined,
  orderDate: Date,
  exceptOrderId?: string,
): Promise<string> {
  if (requested) {
    if (await referenceTaken(tx, workspace.id, requested, exceptOrderId)) {
      throw fieldError('reference', `Reference ${requested} is already used by another sale.`);
    }
    return requested;
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generatedReference(orderDate, workspace.timezone);
    if (!(await referenceTaken(tx, workspace.id, candidate))) return candidate;
  }
  throw new AppError(500, 'INTERNAL_ERROR', 'Could not generate a unique reference. Please enter one.');
}

/** Same matching rule as CSV import: by email when given, otherwise by exact name among customers without email. */
async function resolveCustomer(tx: Tx, workspaceId: string, sale: SaleData): Promise<string> {
  if (sale.customerId) {
    const customer = await tx.customer.findFirst({
      where: { id: sale.customerId, workspaceId },
      select: { id: true },
    });
    if (!customer) throw fieldError('customerId', 'That customer no longer exists. Choose another.');
    return customer.id;
  }
  const name = sale.customerName!;
  const email = sale.customerEmail ?? null;
  const existing = await tx.customer.findFirst({
    where: email ? { workspaceId, email } : { workspaceId, email: null, name },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.customer.create({ data: { workspaceId, name, email }, select: { id: true } });
  return created.id;
}

interface ResolvedLine {
  productId: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

/**
 * Resolves each line to a product: an existing one by id, an existing one by name (the category
 * must match, exactly as CSV import requires), or a new product in a found-or-created category.
 */
async function resolveLines(tx: Tx, workspaceId: string, sale: SaleData): Promise<ResolvedLine[]> {
  const createdByName = new Map<string, string>();
  const resolved: ResolvedLine[] = [];

  for (const [index, line] of sale.lines.entries()) {
    const unitPriceCents = parseMoneyToCents(line.unitPrice)!;
    let productId: string;

    if (line.productId) {
      const product = await tx.product.findFirst({ where: { id: line.productId, workspaceId }, select: { id: true } });
      if (!product) throw fieldError(`lines.${index}.productId`, 'That product no longer exists. Choose another.');
      productId = product.id;
    } else {
      const name = line.productName!;
      const category = line.category!;
      const key = name.toLowerCase();
      const already = createdByName.get(key);
      if (already) {
        productId = already;
      } else {
        const existing = await tx.product.findFirst({
          where: { workspaceId, name },
          select: { id: true, name: true, category: { select: { name: true } } },
        });
        if (existing) {
          if (existing.category.name.toLowerCase() !== category.toLowerCase()) {
            throw fieldError(
              `lines.${index}.category`,
              `"${existing.name}" already exists in category "${existing.category.name}". Pick it from the list or use another name.`,
            );
          }
          productId = existing.id;
        } else {
          const cat = await tx.category.upsert({
            where: { workspaceId_name: { workspaceId, name: category } },
            update: {},
            create: { workspaceId, name: category },
            select: { id: true },
          });
          const product = await tx.product.create({
            data: { workspaceId, categoryId: cat.id, name, unitPrice: centsToDecimal(unitPriceCents) },
            select: { id: true },
          });
          productId = product.id;
        }
        createdByName.set(key, productId);
      }
    }
    resolved.push({
      productId,
      quantity: line.quantity,
      unitPriceCents,
      lineTotalCents: lineTotalCents(unitPriceCents, line.quantity),
    });
  }
  return resolved;
}

function totalOf(lines: ResolvedLine[]): number {
  const total = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
  if (total > MAX_MONEY_CENTS) {
    throw fieldError('lines', 'The sale total exceeds the supported maximum.');
  }
  return total;
}

const itemRows = (lines: ResolvedLine[]) =>
  lines.map((l, position) => ({
    productId: l.productId,
    position,
    quantity: l.quantity,
    unitPrice: centsToDecimal(l.unitPriceCents),
    lineTotal: centsToDecimal(l.lineTotalCents),
  }));

/** A concurrent insert can still win the unique (workspaceId, reference) race; report it as a field error. */
function mapUniqueViolation(err: unknown, reference: string | undefined): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw fieldError(
      'reference',
      reference ? `Reference ${reference} is already used by another sale.` : 'That reference is already in use.',
    );
  }
  throw err;
}

export async function createSale(workspace: SaleWorkspace, userId: string, sale: SaleData): Promise<OrderDetailDto> {
  const orderDate = saleInstant(sale.orderDate, sale.orderTime, workspace.timezone);
  let reference: string | undefined;
  try {
    const id = await prisma.$transaction(async (tx) => {
      reference = await resolveReference(tx, workspace, sale.reference, orderDate);
      const customerId = await resolveCustomer(tx, workspace.id, sale);
      const lines = await resolveLines(tx, workspace.id, sale);
      const total = centsToDecimal(totalOf(lines));
      const order = await tx.order.create({
        data: {
          workspaceId: workspace.id,
          customerId,
          reference,
          orderDate,
          status: sale.status,
          channel: sale.channel,
          currency: workspace.currency,
          subtotal: total,
          total,
          source: 'manual',
          notes: sale.notes ?? null,
          createdById: userId,
          items: { create: itemRows(lines) },
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: workspace.id,
          userId,
          action: 'order.created',
          entityType: 'order',
          entityId: order.id,
          metadata: { reference, total, lines: lines.length },
        },
      });
      return order.id;
    });
    return getOrder(workspace.id, id);
  } catch (err) {
    mapUniqueViolation(err, reference ?? sale.reference);
  }
}

export async function updateSale(
  workspace: SaleWorkspace,
  userId: string,
  orderId: string,
  sale: SaleData,
): Promise<OrderDetailDto> {
  const existing = await prisma.order.findFirst({
    where: { id: orderId, workspaceId: workspace.id },
    select: { id: true, reference: true, total: true, updatedAt: true },
  });
  if (!existing) throw notFound('Sale not found.');
  if (sale.expectedUpdatedAt && sale.expectedUpdatedAt !== existing.updatedAt.toISOString()) throw staleUpdate();

  const orderDate = saleInstant(sale.orderDate, sale.orderTime, workspace.timezone);
  let reference: string | undefined;
  try {
    await prisma.$transaction(async (tx) => {
      reference = sale.reference
        ? await resolveReference(tx, workspace, sale.reference, orderDate, orderId)
        : existing.reference;
      const customerId = await resolveCustomer(tx, workspace.id, sale);
      const lines = await resolveLines(tx, workspace.id, sale);
      const total = centsToDecimal(totalOf(lines));

      // Guarded write: only succeeds if nobody saved this sale since we read it.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, workspaceId: workspace.id, updatedAt: existing.updatedAt },
        data: {
          customerId,
          reference,
          orderDate,
          status: sale.status,
          channel: sale.channel,
          subtotal: total,
          total,
          notes: sale.notes ?? null,
        },
      });
      if (claimed.count !== 1) throw staleUpdate();
      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.orderItem.createMany({ data: itemRows(lines).map((row) => ({ ...row, orderId })) });
      await tx.auditLog.create({
        data: {
          workspaceId: workspace.id,
          userId,
          action: 'order.updated',
          entityType: 'order',
          entityId: orderId,
          metadata: { reference, previousTotal: money(existing.total), total, lines: lines.length },
        },
      });
    });
  } catch (err) {
    mapUniqueViolation(err, reference ?? sale.reference);
  }
  return getOrder(workspace.id, orderId);
}

function staleUpdate() {
  return new AppError(
    409,
    'STALE_UPDATE',
    'This sale was changed by someone else after you opened it. Reload to see the latest version.',
  );
}

export async function deleteSale(workspace: SaleWorkspace, userId: string, orderId: string): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, workspaceId: workspace.id },
    select: { id: true, reference: true, total: true, source: true },
  });
  if (!order) throw notFound('Sale not found.');
  await prisma.$transaction([
    prisma.order.delete({ where: { id: order.id } }),
    prisma.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId,
        action: 'order.deleted',
        entityType: 'order',
        entityId: order.id,
        metadata: { reference: order.reference, total: money(order.total), source: order.source },
      },
    }),
  ]);
}
