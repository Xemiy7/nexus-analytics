/**
 * The documented CSV import format: one row per order line. Rows sharing an order_reference
 * are grouped into a single order, so their order-level columns must agree.
 */
export const IMPORT_COLUMNS = [
  {
    name: 'order_reference',
    required: true,
    description: 'Unique order reference within the workspace, e.g. ORD-10001 (max 40 chars).',
  },
  {
    name: 'order_date',
    required: true,
    description:
      'Order date as YYYY-MM-DD, or an ISO 8601 timestamp (YYYY-MM-DDTHH:mm[:ss][Z|±hh:mm]). Dates without a time are interpreted at noon in the workspace timezone.',
  },
  { name: 'customer_name', required: true, description: 'Customer display name (max 120 chars).' },
  {
    name: 'customer_email',
    required: false,
    description: 'Optional customer email. Used to match existing customers.',
  },
  { name: 'status', required: true, description: 'One of: pending, paid, processing, completed, cancelled, refunded.' },
  { name: 'channel', required: true, description: 'One of: online_store, mobile_app, marketplace, wholesale.' },
  { name: 'product_name', required: true, description: 'Product name (max 120 chars). Created if it does not exist.' },
  { name: 'sku', required: false, description: 'Optional product SKU (max 40 chars).' },
  {
    name: 'category',
    required: true,
    description: 'Product category name (max 80 chars). Created if it does not exist.',
  },
  { name: 'quantity', required: true, description: 'Whole number between 1 and 10000.' },
  { name: 'unit_price', required: true, description: 'Decimal with up to two places, no currency symbol, e.g. 49.90.' },
] as const;

export type ImportColumn = (typeof IMPORT_COLUMNS)[number]['name'];

export const IMPORT_TEMPLATE_CSV =
  [
    IMPORT_COLUMNS.map((c) => c.name).join(','),
    'ORD-90001,2026-11-02,Ada Fictional,ada@example.com,completed,online_store,Linen Throw Blanket,HOME-LTB-01,Home,2,49.90',
    'ORD-90001,2026-11-02,Ada Fictional,ada@example.com,completed,online_store,Stoneware Pasta Bowl,HOME-SPB-04,Home,1,24.00',
    'ORD-90002,2026-11-03T14:30:00Z,Ben Example,,paid,marketplace,Trail Running Socks,,Apparel,3,12.50',
  ].join('\r\n') + '\r\n';

/**
 * Escapes one CSV field per RFC 4180 and neutralises spreadsheet formula injection: values
 * starting with =, +, -, @, tab or carriage return are prefixed with a single quote so that
 * Excel/Sheets treat them as text instead of evaluating them.
 */
export function escapeCsvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsvRow(values: ReadonlyArray<string | number | null | undefined>): string {
  return values.map(escapeCsvField).join(',');
}
