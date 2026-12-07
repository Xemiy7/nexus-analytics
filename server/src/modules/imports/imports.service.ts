import {
  IMPORT_LIMITS,
  centsToDecimal,
  lineTotalCents,
  type ImportJobDto,
  type ImportPreviewDto,
  type ImportRowError,
} from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AppError, conflict, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { finalizeImport, parseImportCsv, validateRecords, type NormalizedOrder } from './csvValidation';

const MAX_RETURNED_ERRORS = 200;

interface WorkspaceRef {
  id: string;
  timezone: string;
  currency: string;
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/^.*[\\/]/, '');
  return base.replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'upload.csv';
}

/**
 * Checks that need persisted state: order references that already exist in the workspace,
 * and products whose stored SKU/category disagree with the file.
 */
async function databaseErrors(
  workspaceId: string,
  result: ReturnType<typeof validateRecords>,
): Promise<ImportRowError[]> {
  const errors: ImportRowError[] = [];
  const references = [...result.rowsByReference.keys()];

  for (let i = 0; i < references.length; i += 1000) {
    const existing = await prisma.order.findMany({
      where: { workspaceId, reference: { in: references.slice(i, i + 1000) } },
      select: { reference: true },
    });
    for (const { reference } of existing) {
      for (const row of result.rowsByReference.get(reference) ?? []) {
        errors.push({
          row,
          column: 'order_reference',
          message: `Order ${reference} already exists in this workspace.`,
        });
      }
    }
  }

  const lines = [...result.orders.values()].flatMap((o) => o.lines);
  const names = [...new Set(lines.map((l) => l.productName))];
  const skus = [...new Set(lines.map((l) => l.sku).filter((s): s is string => s !== null))];
  const products = await prisma.product.findMany({
    where: { workspaceId, OR: [{ name: { in: names } }, ...(skus.length ? [{ sku: { in: skus } }] : [])] },
    select: { name: true, sku: true, category: { select: { name: true } } },
  });
  const byName = new Map(products.map((p) => [p.name.toLowerCase(), p]));
  const bySku = new Map(products.filter((p) => p.sku).map((p) => [p.sku!.toLowerCase(), p]));

  for (const line of lines) {
    const product = byName.get(line.productName.toLowerCase());
    if (product) {
      if (product.category.name.toLowerCase() !== line.category.toLowerCase()) {
        errors.push({
          row: line.row,
          column: 'category',
          message: `Product "${product.name}" already exists in category "${product.category.name}".`,
        });
      } else if (line.sku && product.sku && product.sku.toLowerCase() !== line.sku.toLowerCase()) {
        errors.push({
          row: line.row,
          column: 'sku',
          message: `Product "${product.name}" already has SKU ${product.sku}.`,
        });
      }
    } else if (line.sku) {
      const skuOwner = bySku.get(line.sku.toLowerCase());
      if (skuOwner) {
        errors.push({
          row: line.row,
          column: 'sku',
          message: `SKU ${line.sku} already belongs to "${skuOwner.name}".`,
        });
      }
    }
  }
  return errors;
}

export async function previewImport(
  workspace: WorkspaceRef,
  userId: string,
  file: { buffer: Buffer; originalname: string },
): Promise<ImportPreviewDto> {
  const fileHash = createHash('sha256').update(file.buffer).digest('hex');
  const alreadyImported = await prisma.importJob.findFirst({
    where: { workspaceId: workspace.id, fileHash, status: 'completed' },
    select: { completedAt: true },
  });
  if (alreadyImported) {
    throw new AppError(
      409,
      'IMPORT_DUPLICATE',
      `This exact file was already imported${alreadyImported.completedAt ? ` on ${alreadyImported.completedAt.toISOString().slice(0, 10)}` : ''}.`,
    );
  }

  const parsed = parseImportCsv(file.buffer);
  const validation = validateRecords(parsed.records, { timezone: workspace.timezone, now: new Date() });
  const outcome = finalizeImport(validation, await databaseErrors(workspace.id, validation));

  const expiresAt = new Date(Date.now() + IMPORT_LIMITS.previewTtlMinutes * 60 * 1000);
  const job = await prisma.importJob.create({
    data: {
      workspaceId: workspace.id,
      userId,
      filename: sanitizeFilename(file.originalname),
      fileHash,
      status: 'previewed',
      totalRows: parsed.records.length,
      acceptedRows: outcome.acceptedRows,
      rejectedRows: outcome.rejectedRows,
      payload: outcome.accepted as unknown as Prisma.InputJsonValue,
      errors: outcome.errors.slice(0, MAX_RETURNED_ERRORS) as unknown as Prisma.InputJsonValue,
      expiresAt,
    },
  });

  return {
    importId: job.id,
    filename: job.filename,
    totalRows: job.totalRows,
    acceptedRows: outcome.acceptedRows,
    rejectedRows: outcome.rejectedRows,
    acceptedOrders: outcome.accepted.length,
    errors: outcome.errors.slice(0, MAX_RETURNED_ERRORS),
    errorsTruncated: outcome.errors.length > MAX_RETURNED_ERRORS,
    previewRows: outcome.previewRows,
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Commits a previewed import atomically: either every accepted order is written, or nothing is.
 * The previewed → completed status transition is a guarded update inside the transaction, so a
 * double-submitted confirm cannot import twice.
 */
export async function confirmImport(workspace: WorkspaceRef, userId: string, importId: string): Promise<ImportJobDto> {
  const job = await prisma.importJob.findFirst({ where: { id: importId, workspaceId: workspace.id } });
  if (!job) throw notFound('Import not found.');
  if (job.userId !== userId)
    throw new AppError(403, 'FORBIDDEN', 'Only the person who uploaded this file can confirm it.');
  if (job.status === 'completed') throw conflict('This import has already been completed.');
  if (job.status !== 'previewed') throw conflict('This import can no longer be confirmed. Upload the file again.');
  if (job.expiresAt <= new Date()) {
    await prisma.importJob.update({ where: { id: job.id }, data: { status: 'expired', payload: Prisma.DbNull } });
    throw new AppError(410, 'IMPORT_EXPIRED', 'This preview has expired. Upload the file again to re-validate it.');
  }

  const orders = (job.payload ?? []) as unknown as NormalizedOrder[];
  if (orders.length === 0) throw new AppError(422, 'IMPORT_INVALID', 'There are no valid rows to import.');

  await prisma.$transaction(
    async (tx) => {
      const claimed = await tx.importJob.updateMany({
        where: { id: job.id, status: 'previewed' },
        data: { status: 'completed', completedAt: new Date() },
      });
      if (claimed.count !== 1) throw conflict('This import has already been completed.');

      // References may have been created since the preview (e.g. a parallel import).
      const clash = await tx.order.findFirst({
        where: { workspaceId: workspace.id, reference: { in: orders.map((o) => o.reference) } },
        select: { reference: true },
      });
      if (clash) throw conflict(`Order ${clash.reference} was created after this preview. Upload the file again.`);

      // Categories
      const categoryNames = [...new Set(orders.flatMap((o) => o.lines.map((l) => l.category)))];
      const categoryIds = new Map<string, string>();
      for (const name of categoryNames) {
        const category = await tx.category.upsert({
          where: { workspaceId_name: { workspaceId: workspace.id, name } },
          update: {},
          create: { workspaceId: workspace.id, name },
          select: { id: true, name: true },
        });
        categoryIds.set(name.toLowerCase(), category.id);
      }

      // Products (existing ones were checked for conflicts during preview)
      const productIds = new Map<string, string>();
      const lines = orders.flatMap((o) => o.lines);
      const existingProducts = await tx.product.findMany({
        where: { workspaceId: workspace.id, name: { in: [...new Set(lines.map((l) => l.productName))] } },
        select: { id: true, name: true },
      });
      for (const p of existingProducts) productIds.set(p.name.toLowerCase(), p.id);
      for (const line of lines) {
        const key = line.productName.toLowerCase();
        if (productIds.has(key)) continue;
        const product = await tx.product.create({
          data: {
            workspaceId: workspace.id,
            categoryId: categoryIds.get(line.category.toLowerCase())!,
            name: line.productName,
            sku: line.sku,
            unitPrice: centsToDecimal(line.unitPriceCents),
          },
          select: { id: true },
        });
        productIds.set(key, product.id);
      }

      // Customers: match by email when present, otherwise by exact name among email-less customers.
      const customerIds = new Map<string, string>();
      for (const order of orders) {
        const key = order.customerEmail ? `e:${order.customerEmail}` : `n:${order.customerName.toLowerCase()}`;
        if (customerIds.has(key)) continue;
        const existing = await tx.customer.findFirst({
          where: order.customerEmail
            ? { workspaceId: workspace.id, email: order.customerEmail }
            : { workspaceId: workspace.id, email: null, name: order.customerName },
          select: { id: true },
        });
        const id =
          existing?.id ??
          (
            await tx.customer.create({
              data: { workspaceId: workspace.id, name: order.customerName, email: order.customerEmail },
              select: { id: true },
            })
          ).id;
        customerIds.set(key, id);
      }

      // Orders and items in bulk.
      const orderRows: Prisma.OrderCreateManyInput[] = [];
      const itemRows: Prisma.OrderItemCreateManyInput[] = [];
      for (const order of orders) {
        const orderId = randomUUID();
        let subtotal = 0;
        for (const line of order.lines) {
          const lineTotal = lineTotalCents(line.unitPriceCents, line.quantity);
          subtotal += lineTotal;
          itemRows.push({
            id: randomUUID(),
            orderId,
            productId: productIds.get(line.productName.toLowerCase())!,
            quantity: line.quantity,
            unitPrice: centsToDecimal(line.unitPriceCents),
            lineTotal: centsToDecimal(lineTotal),
          });
        }
        const key = order.customerEmail ? `e:${order.customerEmail}` : `n:${order.customerName.toLowerCase()}`;
        orderRows.push({
          id: orderId,
          workspaceId: workspace.id,
          customerId: customerIds.get(key)!,
          reference: order.reference,
          orderDate: new Date(order.orderDate),
          status: order.status,
          channel: order.channel,
          currency: workspace.currency,
          subtotal: centsToDecimal(subtotal),
          total: centsToDecimal(subtotal),
          source: 'import',
          importJobId: job.id,
          createdById: userId,
        });
      }
      for (let i = 0; i < orderRows.length; i += 500) await tx.order.createMany({ data: orderRows.slice(i, i + 500) });
      for (let i = 0; i < itemRows.length; i += 1000)
        await tx.orderItem.createMany({ data: itemRows.slice(i, i + 1000) });

      await tx.importJob.update({
        where: { id: job.id },
        data: { ordersCreated: orderRows.length, payload: Prisma.DbNull },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: workspace.id,
          userId,
          action: 'import.completed',
          entityType: 'import_job',
          entityId: job.id,
          metadata: { orders: orderRows.length, rows: job.acceptedRows, rejectedRows: job.rejectedRows },
        },
      });
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  return getImportJob(workspace.id, job.id);
}

const jobInclude = { user: { select: { id: true, name: true } } } satisfies Prisma.ImportJobInclude;

function toJobDto(job: Prisma.ImportJobGetPayload<{ include: typeof jobInclude }>): ImportJobDto {
  // Previews past their expiry are reported as expired even before a confirm attempt marks them.
  const status = job.status === 'previewed' && job.expiresAt <= new Date() ? 'expired' : job.status;
  return {
    id: job.id,
    filename: job.filename,
    status,
    totalRows: job.totalRows,
    acceptedRows: job.acceptedRows,
    rejectedRows: job.rejectedRows,
    ordersCreated: job.ordersCreated,
    importedBy: job.user,
    createdAt: job.createdAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}

export async function getImportJob(
  workspaceId: string,
  id: string,
): Promise<ImportJobDto & { errors: ImportRowError[] }> {
  const job = await prisma.importJob.findFirst({ where: { id, workspaceId }, include: jobInclude });
  if (!job) throw notFound('Import not found.');
  return { ...toJobDto(job), errors: (job.errors ?? []) as unknown as ImportRowError[] };
}

export async function listImportJobs(workspaceId: string): Promise<ImportJobDto[]> {
  const jobs = await prisma.importJob.findMany({
    where: { workspaceId },
    include: jobInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 20,
  });
  return jobs.map(toJobDto);
}
