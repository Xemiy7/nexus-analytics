import { CHANNEL_LABELS, ORDER_STATUS_LABELS, toCsvRow, type ReportsQuery } from '@nexus/shared';
import { formatInTimeZone } from 'date-fns-tz';
import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { buildOrderBy, buildOrdersWhere, orderRowSelect, toOrderRowDto } from './reports.service';

const BATCH_SIZE = 1000;
/** Hard ceiling so a single export cannot monopolise the API. */
export const MAX_EXPORT_ROWS = 100_000;

const HEADER = [
  'order_reference',
  'order_date',
  'customer_name',
  'customer_email',
  'status',
  'channel',
  'categories',
  'items',
  'currency',
  'total',
];

export function exportFilename(reportName: string, now: Date, timezone: string): string {
  return `nexus-${reportName}-${formatInTimeZone(now, timezone, 'yyyy-MM-dd')}.csv`;
}

/**
 * Streams the filtered orders as CSV in batches (keyset-free offset batching over a stable sort),
 * so memory stays flat regardless of result size. Every field passes through escapeCsvField,
 * which quotes delimiters and neutralises spreadsheet formulas.
 */
export async function streamOrdersCsv(
  res: Response,
  workspace: { id: string; timezone: string },
  query: ReportsQuery,
): Promise<void> {
  const where = buildOrdersWhere(workspace.id, workspace.timezone, query);
  const orderBy = buildOrderBy(query.sort, query.dir);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${exportFilename('orders-report', new Date(), workspace.timezone)}"`,
  );
  res.setHeader('Cache-Control', 'no-store');
  // UTF-8 BOM so Excel detects the encoding of non-ASCII customer names.
  res.write('\uFEFF' + HEADER.join(',') + '\r\n');

  for (let skip = 0; skip < MAX_EXPORT_ROWS; skip += BATCH_SIZE) {
    const batch = await prisma.order.findMany({
      where,
      orderBy,
      skip,
      take: Math.min(BATCH_SIZE, MAX_EXPORT_ROWS - skip),
      select: orderRowSelect,
    });
    if (batch.length === 0) break;
    const chunk = batch
      .map(toOrderRowDto)
      .map((o) =>
        toCsvRow([
          o.reference,
          formatInTimeZone(new Date(o.orderDate), workspace.timezone, 'yyyy-MM-dd HH:mm'),
          o.customer.name,
          o.customer.email,
          ORDER_STATUS_LABELS[o.status],
          CHANNEL_LABELS[o.channel],
          o.categories.join('; '),
          o.itemCount,
          o.currency,
          o.total,
        ]),
      )
      .join('\r\n');
    res.write(chunk + '\r\n');
    if (batch.length < BATCH_SIZE) break;
  }
  res.end();
}
