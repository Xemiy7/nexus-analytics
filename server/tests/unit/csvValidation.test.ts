import { IMPORT_TEMPLATE_CSV } from '@nexus/shared';
import { describe, expect, it } from 'vitest';
import {
  finalizeImport,
  parseImportCsv,
  parseOrderDate,
  validateRecords,
} from '../../src/modules/imports/csvValidation';
import { sanitizeFilename } from '../../src/modules/imports/imports.service';
import { DEMO_WORKSPACES } from '../../prisma/demoWorkspaces';

const HEADER =
  'order_reference,order_date,customer_name,customer_email,status,channel,product_name,sku,category,quantity,unit_price';
const ctx = { timezone: 'UTC', now: new Date('2026-12-01T00:00:00Z') };
const csv = (...rows: string[]) => Buffer.from([HEADER, ...rows].join('\n'));

describe('parseImportCsv', () => {
  it('parses the published template', () => {
    const parsed = parseImportCsv(Buffer.from(IMPORT_TEMPLATE_CSV));
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0]).toMatchObject({ order_reference: 'ORD-90001', quantity: '2', unit_price: '49.90' });
  });

  it('keeps the template importable into the demo workspaces', () => {
    // The import rejects a product whose name or SKU already exists with a different category/SKU,
    // so a template product that collides with the demo catalogue would fail for every new user.
    const { records } = parseImportCsv(Buffer.from(IMPORT_TEMPLATE_CSV));
    for (const fixture of DEMO_WORKSPACES) {
      const catalogue = Object.entries(fixture.catalogue).flatMap(([category, items]) =>
        items.map(([name, sku]) => ({ category, name: name.toLowerCase(), sku: sku.toLowerCase() })),
      );
      for (const record of records) {
        const byName = catalogue.find((p) => p.name === record.product_name?.toLowerCase());
        const bySku = record.sku ? catalogue.find((p) => p.sku === record.sku?.toLowerCase()) : undefined;
        expect(byName, `${record.product_name} collides with ${fixture.name}`).toBeUndefined();
        expect(bySku, `${record.sku} collides with ${fixture.name}`).toBeUndefined();
      }
    }
  });

  it('accepts columns in any order, with a BOM and quoted fields', () => {
    const file =
      '\uFEFFcategory,order_reference,order_date,customer_name,status,channel,product_name,quantity,unit_price\n' +
      'Home,A-1,2026-01-05,"Doe, Jane",paid,online_store,"Mug ""Large""",1,9.50\n';
    const parsed = parseImportCsv(Buffer.from(file));
    expect(parsed.records[0]).toMatchObject({
      customer_name: 'Doe, Jane',
      product_name: 'Mug "Large"',
      category: 'Home',
    });
  });

  it.each([
    ['an empty file', ''],
    ['a header only', HEADER],
    ['a missing required column', 'order_reference,order_date\nA,2026-01-01'],
    ['an unknown column', `${HEADER},discount\nA,2026-01-01,X,,paid,online_store,P,,C,1,1.00,5`],
    ['a duplicated column', `${HEADER},status\n`],
    ['binary content', '\u0000\u0001\u0002'],
  ])('rejects %s', (_label, content) => {
    expect(() => parseImportCsv(Buffer.from(content))).toThrow();
  });

  it('rejects more than the maximum number of rows', () => {
    const rows = Array.from({ length: 5001 }, (_, i) => `R-${i},2026-01-01,X,,paid,online_store,P,,C,1,1.00`);
    expect(() => parseImportCsv(csv(...rows))).toThrow(/limit is 5000/);
  });
});

describe('parseOrderDate', () => {
  it('reads plain dates as noon in the workspace timezone', () => {
    expect(parseOrderDate('2026-01-05', 'UTC')?.toISOString()).toBe('2026-01-05T12:00:00.000Z');
    expect(parseOrderDate('2026-01-05', 'Asia/Tokyo')?.toISOString()).toBe('2026-01-05T03:00:00.000Z');
  });

  it('honours explicit offsets and interprets naive timestamps in the workspace timezone', () => {
    expect(parseOrderDate('2026-01-05T10:00:00Z', 'Asia/Tokyo')?.toISOString()).toBe('2026-01-05T10:00:00.000Z');
    expect(parseOrderDate('2026-01-05T10:00:00+02:00', 'UTC')?.toISOString()).toBe('2026-01-05T08:00:00.000Z');
    expect(parseOrderDate('2026-01-05T10:00', 'America/New_York')?.toISOString()).toBe('2026-01-05T15:00:00.000Z');
  });

  it.each(['2026-02-30', '05/01/2026', '2026-01-05T25:00', 'yesterday', '2026-1-5'])('rejects %j', (value) => {
    expect(parseOrderDate(value, 'UTC')).toBeNull();
  });
});

describe('validateRecords + finalizeImport', () => {
  it('groups lines with the same reference into one order', () => {
    const { records } = parseImportCsv(
      csv(
        'A-1,2026-01-05,Ada,ada@example.com,completed,online_store,Mug,,Kitchen,2,10.00',
        'A-1,2026-01-05,Ada,ada@example.com,completed,online_store,Plate,,Kitchen,1,5.50',
        'B-1,2026-01-06,Ben,,paid,marketplace,Mug,,Kitchen,1,10.00',
      ),
    );
    const outcome = finalizeImport(validateRecords(records, ctx));
    expect(outcome.errors).toEqual([]);
    expect(outcome.accepted).toHaveLength(2);
    expect(outcome.accepted[0]!.lines).toHaveLength(2);
    expect(outcome).toMatchObject({ acceptedRows: 3, rejectedRows: 0 });
    expect(outcome.previewRows[0]).toMatchObject({ valid: true, lineTotal: '20.00' });
  });

  it('reports row-level errors with column names', () => {
    const { records } = parseImportCsv(
      csv(
        'A-1,2026-13-01,Ada,not-an-email,shipped,fax,Mug,,Kitchen,0,1.234',
        ',2026-01-05,,,paid,online_store,,,,1,-1',
      ),
    );
    const { errors } = finalizeImport(validateRecords(records, ctx));
    const columns = (row: number) => errors.filter((e) => e.row === row).map((e) => e.column);
    expect(columns(1)).toEqual(
      expect.arrayContaining(['order_date', 'customer_email', 'status', 'channel', 'quantity', 'unit_price']),
    );
    expect(columns(2)).toEqual(
      expect.arrayContaining(['order_reference', 'customer_name', 'product_name', 'category', 'unit_price']),
    );
  });

  it('rejects the whole order when any of its lines is invalid (no partial orders)', () => {
    const { records } = parseImportCsv(
      csv(
        'A-1,2026-01-05,Ada,,completed,online_store,Mug,,Kitchen,1,10.00',
        'A-1,2026-01-05,Ada,,completed,online_store,Plate,,Kitchen,abc,5.00',
        'B-1,2026-01-05,Ben,,completed,online_store,Mug,,Kitchen,1,10.00',
      ),
    );
    const outcome = finalizeImport(validateRecords(records, ctx));
    expect(outcome.accepted.map((o) => o.reference)).toEqual(['B-1']);
    expect(outcome).toMatchObject({ acceptedRows: 1, rejectedRows: 2 });
    expect(outcome.errors.find((e) => e.row === 1)?.message).toMatch(/another line of order A-1/);
  });

  it('rejects lines whose order-level fields disagree', () => {
    const { records } = parseImportCsv(
      csv(
        'A-1,2026-01-05,Ada,,completed,online_store,Mug,,Kitchen,1,10.00',
        'A-1,2026-01-05,Ada,,refunded,online_store,Plate,,Kitchen,1,5.00',
      ),
    );
    const outcome = finalizeImport(validateRecords(records, ctx));
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.errors.find((e) => e.row === 2)).toMatchObject({ column: 'status' });
  });

  it('rejects inconsistent product categories within the file', () => {
    const { records } = parseImportCsv(
      csv(
        'A-1,2026-01-05,Ada,,completed,online_store,Mug,,Kitchen,1,10.00',
        'B-1,2026-01-05,Ben,,completed,online_store,Mug,,Garden,1,10.00',
      ),
    );
    const outcome = finalizeImport(validateRecords(records, ctx));
    expect(outcome.accepted.map((o) => o.reference)).toEqual(['A-1']);
  });

  it('rejects future dates', () => {
    const { records } = parseImportCsv(csv('A-1,2027-06-01,Ada,,completed,online_store,Mug,,Kitchen,1,10.00'));
    expect(finalizeImport(validateRecords(records, ctx)).errors[0]).toMatchObject({ column: 'order_date' });
  });

  it('applies database-level errors passed in by the service', () => {
    const { records } = parseImportCsv(csv('A-1,2026-01-05,Ada,,completed,online_store,Mug,,Kitchen,1,10.00'));
    const outcome = finalizeImport(validateRecords(records, ctx), [
      { row: 1, column: 'order_reference', message: 'exists' },
    ]);
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.rejectedRows).toBe(1);
  });
});

describe('sanitizeFilename', () => {
  it('strips paths and unsafe characters', () => {
    expect(sanitizeFilename('C:\\Users\\x\\orders.csv')).toBe('orders.csv');
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('<script>.csv')).toBe('_script_.csv');
  });
});
