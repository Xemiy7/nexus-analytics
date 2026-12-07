import {
  CHANNELS,
  IMPORT_COLUMNS,
  IMPORT_LIMITS,
  MAX_MONEY_CENTS,
  ORDER_REFERENCE_PATTERN,
  ORDER_STATUSES,
  SALE_LIMITS,
  centsToDecimal,
  lineTotalCents,
  parseMoneyToCents,
  type Channel,
  type ImportColumn,
  type ImportPreviewRow,
  type ImportRowError,
  type OrderStatus,
} from '@nexus/shared';
import { parse as parseCsvSync } from 'csv-parse/sync';
import { fromZonedTime } from 'date-fns-tz';
import { AppError } from '../../lib/errors';

/**
 * Pure CSV parsing and row validation for imports. No database access happens here; the
 * service layer adds checks that need persisted state (duplicate references, product conflicts).
 * All input is treated as untrusted.
 */

export interface NormalizedLine {
  row: number;
  productName: string;
  sku: string | null;
  category: string;
  quantity: number;
  unitPriceCents: number;
}

export interface NormalizedOrder {
  reference: string;
  /** ISO 8601 UTC instant. */
  orderDate: string;
  customerName: string;
  customerEmail: string | null;
  status: OrderStatus;
  channel: Channel;
  lines: NormalizedLine[];
}

export interface ParsedCsv {
  header: ImportColumn[];
  records: Record<ImportColumn, string>[];
}

const importInvalid = (message: string) => new AppError(422, 'IMPORT_INVALID', message);

/** Parses CSV bytes into records keyed by the documented column names. */
export function parseImportCsv(buffer: Buffer): ParsedCsv {
  if (buffer.length === 0) throw importInvalid('The file is empty.');
  if (buffer.includes(0)) throw importInvalid('The file does not look like a text CSV file.');
  const text = buffer.toString('utf8');
  if (text.includes('�')) throw importInvalid('The file must be UTF-8 encoded.');

  let rows: string[][];
  try {
    rows = parseCsvSync(text, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      max_record_size: 64 * 1024,
    }) as string[][];
  } catch {
    throw importInvalid('The file could not be parsed as CSV. Check quoting and delimiters.');
  }

  const [rawHeader, ...data] = rows;
  if (!rawHeader) throw importInvalid('The file is empty.');
  const header = rawHeader.map((h) => h.trim().toLowerCase());

  const known = new Set<string>(IMPORT_COLUMNS.map((c) => c.name));
  const missing = IMPORT_COLUMNS.filter((c) => c.required && !header.includes(c.name)).map((c) => c.name);
  if (missing.length)
    throw importInvalid(
      `Missing required column(s): ${missing.join(', ')}. Download the template for the expected header.`,
    );
  const unknown = header.filter((h) => !known.has(h));
  if (unknown.length)
    throw importInvalid(`Unknown column(s): ${unknown.slice(0, 5).join(', ')}. Remove them or download the template.`);
  const duplicates = header.filter((h, i) => header.indexOf(h) !== i);
  if (duplicates.length) throw importInvalid(`Duplicate column(s): ${[...new Set(duplicates)].join(', ')}.`);

  if (data.length === 0) throw importInvalid('The file has a header but no data rows.');
  if (data.length > IMPORT_LIMITS.maxRows) {
    throw importInvalid(
      `The file has ${data.length} data rows; the limit is ${IMPORT_LIMITS.maxRows}. Split it into smaller files.`,
    );
  }

  const records = data.map((cells) => {
    const record = {} as Record<ImportColumn, string>;
    for (const col of IMPORT_COLUMNS) {
      const index = header.indexOf(col.name);
      record[col.name] = index >= 0 ? (cells[index] ?? '').trim() : '';
    }
    return record;
  });
  return { header: header as ImportColumn[], records };
}

const REFERENCE_PATTERN = ORDER_REFERENCE_PATTERN;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/;
const MIN_ORDER_DATE = Date.UTC(2000, 0, 1);
const MAX_UNIT_PRICE_CENTS = SALE_LIMITS.maxUnitPriceCents;

function isRealDate(date: string): boolean {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Parses an order date. Plain dates mean noon in the workspace timezone (so they never shift to
 * a neighbouring day); timestamps without an offset are interpreted in the workspace timezone.
 */
export function parseOrderDate(value: string, timezone: string): Date | null {
  if (DATE_ONLY.test(value)) {
    if (!isRealDate(value)) return null;
    return fromZonedTime(`${value}T12:00:00`, timezone);
  }
  const match = DATE_TIME.exec(value);
  if (!match) return null;
  const [, date, hh, mm, ss = '00', ms = '', offset] = match;
  if (!isRealDate(date!) || Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return null;
  const local = `${date}T${hh}:${mm}:${ss}${ms}`;
  const instant = offset ? new Date(`${local}${offset}`) : fromZonedTime(local, timezone);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

export interface ValidationContext {
  timezone: string;
  now: Date;
}

export interface ValidationResult {
  orders: Map<string, NormalizedOrder>;
  /** Row numbers (1-based) that belong to each order reference. */
  rowsByReference: Map<string, number[]>;
  errors: ImportRowError[];
  rawRows: Record<ImportColumn, string>[];
}

/** Validates each row and groups valid lines into orders. */
export function validateRecords(records: Record<ImportColumn, string>[], ctx: ValidationContext): ValidationResult {
  const errors: ImportRowError[] = [];
  const orders = new Map<string, NormalizedOrder>();
  const rowsByReference = new Map<string, number[]>();
  const firstRowOfOrder = new Map<string, number>();
  const productIdentity = new Map<string, { sku: string | null; category: string; row: number }>();
  const maxDate = ctx.now.getTime() + 24 * 60 * 60 * 1000;

  records.forEach((r, index) => {
    const row = index + 1;
    const rowErrors: ImportRowError[] = [];
    const fail = (column: ImportColumn, message: string) => rowErrors.push({ row, column, message });

    const reference = r.order_reference;
    if (!reference) fail('order_reference', 'Order reference is required.');
    else if (!REFERENCE_PATTERN.test(reference))
      fail('order_reference', 'Use 1–40 letters, digits or . _ - / # (starting with a letter or digit).');

    const date = r.order_date ? parseOrderDate(r.order_date, ctx.timezone) : null;
    if (!r.order_date) fail('order_date', 'Order date is required.');
    else if (!date) fail('order_date', 'Use YYYY-MM-DD or an ISO 8601 timestamp.');
    else if (date.getTime() < MIN_ORDER_DATE || date.getTime() > maxDate)
      fail('order_date', 'Date must be between 2000-01-01 and today.');

    if (!r.customer_name) fail('customer_name', 'Customer name is required.');
    else if (r.customer_name.length > 120) fail('customer_name', 'Customer name must be at most 120 characters.');

    const email = r.customer_email ? r.customer_email.toLowerCase() : null;
    if (email && (email.length > 254 || !EMAIL_PATTERN.test(email)))
      fail('customer_email', 'Customer email is not a valid address.');

    const status = r.status.toLowerCase() as OrderStatus;
    if (!r.status) fail('status', 'Status is required.');
    else if (!ORDER_STATUSES.includes(status)) fail('status', `Status must be one of: ${ORDER_STATUSES.join(', ')}.`);

    const channel = r.channel.toLowerCase().replace(/[\s-]+/g, '_') as Channel;
    if (!r.channel) fail('channel', 'Channel is required.');
    else if (!CHANNELS.includes(channel)) fail('channel', `Channel must be one of: ${CHANNELS.join(', ')}.`);

    if (!r.product_name) fail('product_name', 'Product name is required.');
    else if (r.product_name.length > 120) fail('product_name', 'Product name must be at most 120 characters.');

    const sku = r.sku || null;
    if (sku && sku.length > 40) fail('sku', 'SKU must be at most 40 characters.');

    if (!r.category) fail('category', 'Category is required.');
    else if (r.category.length > 80) fail('category', 'Category must be at most 80 characters.');

    const quantity = /^\d{1,5}$/.test(r.quantity) ? Number(r.quantity) : NaN;
    if (!r.quantity) fail('quantity', 'Quantity is required.');
    else if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000)
      fail('quantity', 'Quantity must be a whole number from 1 to 10000.');

    const unitPriceCents = parseMoneyToCents(r.unit_price);
    if (!r.unit_price) fail('unit_price', 'Unit price is required.');
    else if (unitPriceCents === null) fail('unit_price', 'Use a plain number with up to two decimals, e.g. 49.90.');
    else if (unitPriceCents < 0 || unitPriceCents > MAX_UNIT_PRICE_CENTS)
      fail('unit_price', 'Unit price must be between 0 and 1000000.');

    // Product identity must be consistent within the file.
    if (r.product_name && r.category) {
      const key = r.product_name.toLowerCase();
      const seen = productIdentity.get(key);
      if (!seen) productIdentity.set(key, { sku, category: r.category, row });
      else if (seen.category.toLowerCase() !== r.category.toLowerCase()) {
        fail('category', `Product "${r.product_name}" has category "${seen.category}" on row ${seen.row}.`);
      } else if ((seen.sku ?? '') !== (sku ?? '')) {
        fail('sku', `Product "${r.product_name}" has a different SKU on row ${seen.row}.`);
      }
    }

    if (reference) {
      const list = rowsByReference.get(reference) ?? [];
      list.push(row);
      rowsByReference.set(reference, list);
    }

    if (rowErrors.length === 0 && reference && date) {
      const existing = orders.get(reference);
      const line: NormalizedLine = {
        row,
        productName: r.product_name,
        sku,
        category: r.category,
        quantity,
        unitPriceCents: unitPriceCents!,
      };
      if (!existing) {
        firstRowOfOrder.set(reference, row);
        orders.set(reference, {
          reference,
          orderDate: date.toISOString(),
          customerName: r.customer_name,
          customerEmail: email,
          status,
          channel,
          lines: [line],
        });
      } else {
        // Order-level columns must agree across all lines of the same order.
        const first = firstRowOfOrder.get(reference)!;
        const mismatch = (
          [
            ['order_date', existing.orderDate !== date.toISOString()],
            ['customer_name', existing.customerName !== r.customer_name],
            ['customer_email', existing.customerEmail !== email],
            ['status', existing.status !== status],
            ['channel', existing.channel !== channel],
          ] as const
        ).find(([, differs]) => differs);
        if (mismatch) fail(mismatch[0], `Does not match row ${first} of order ${reference}.`);
        else existing.lines.push(line);
      }
    }
    errors.push(...rowErrors);
  });

  return { orders, rowsByReference, errors, rawRows: records };
}

export interface ImportOutcome {
  accepted: NormalizedOrder[];
  acceptedRows: number;
  rejectedRows: number;
  errors: ImportRowError[];
  previewRows: ImportPreviewRow[];
}

/**
 * Applies the all-lines-or-nothing rule per order: if any line of an order is invalid, the
 * whole order is rejected, so an import never creates a partial order.
 */
export function finalizeImport(result: ValidationResult, extraErrors: ImportRowError[] = []): ImportOutcome {
  const errors = [...result.errors, ...extraErrors];
  const invalidRows = new Set(errors.map((e) => e.row));

  const rejectedReferences = new Set<string>();
  for (const [reference, rows] of result.rowsByReference) {
    if (rows.some((r) => invalidRows.has(r))) rejectedReferences.add(reference);
  }
  for (const reference of rejectedReferences) {
    for (const row of result.rowsByReference.get(reference) ?? []) {
      if (!invalidRows.has(row)) {
        errors.push({ row, message: `Not imported because another line of order ${reference} has errors.` });
        invalidRows.add(row);
      }
    }
  }
  // Rows without a usable reference are already invalid via their own errors.

  const accepted = [...result.orders.values()].filter((o) => !rejectedReferences.has(o.reference));
  for (const order of accepted) {
    const total = order.lines.reduce((s, l) => s + lineTotalCents(l.unitPriceCents, l.quantity), 0);
    if (total > MAX_MONEY_CENTS) {
      // Extremely unlikely given per-line limits, but keep DECIMAL(12,2) safe.
      rejectedReferences.add(order.reference);
      for (const row of result.rowsByReference.get(order.reference) ?? []) {
        errors.push({ row, column: 'unit_price', message: 'Order total exceeds the supported maximum.' });
        invalidRows.add(row);
      }
    }
  }
  const finalAccepted = accepted.filter((o) => !rejectedReferences.has(o.reference));

  errors.sort((a, b) => a.row - b.row);
  const totalRows = result.rawRows.length;
  const previewRows: ImportPreviewRow[] = result.rawRows.slice(0, IMPORT_LIMITS.previewRows).map((r, i) => {
    const row = i + 1;
    const valid = !invalidRows.has(row);
    const cents = parseMoneyToCents(r.unit_price);
    return {
      row,
      orderReference: r.order_reference,
      orderDate: r.order_date,
      customerName: r.customer_name,
      status: r.status,
      channel: r.channel,
      productName: r.product_name,
      category: r.category,
      quantity: r.quantity,
      unitPrice: r.unit_price,
      lineTotal: valid && cents !== null ? centsToDecimal(lineTotalCents(cents, Number(r.quantity))) : null,
      valid,
    };
  });

  return {
    accepted: finalAccepted,
    acceptedRows: totalRows - invalidRows.size,
    rejectedRows: invalidRows.size,
    errors,
    previewRows,
  };
}
