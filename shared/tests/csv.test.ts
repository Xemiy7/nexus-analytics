import { describe, expect, it } from 'vitest';
import { IMPORT_COLUMNS, IMPORT_TEMPLATE_CSV, escapeCsvField, toCsvRow } from '../src/csv';

describe('escapeCsvField', () => {
  it('leaves plain values untouched', () => {
    expect(escapeCsvField('Linen Throw')).toBe('Linen Throw');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(escapeCsvField('Smith, Jane')).toBe('"Smith, Jane"');
    expect(escapeCsvField('The "Best" Mug')).toBe('"The ""Best"" Mug"');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField('a\r\nb')).toBe('"a\r\nb"');
  });

  it.each(['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tTAB'])('neutralises formula injection in %j', (payload) => {
    expect(escapeCsvField(payload).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('quotes an injected value that also needs CSV escaping', () => {
    expect(escapeCsvField('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it('does not alter numeric values', () => {
    expect(escapeCsvField(-12.5)).toBe('-12.5');
  });
});

describe('toCsvRow', () => {
  it('joins escaped fields', () => {
    expect(toCsvRow(['ORD-1', 'Smith, Jane', 10])).toBe('ORD-1,"Smith, Jane",10');
  });
});

describe('import template', () => {
  it('starts with the documented header row', () => {
    const header = IMPORT_TEMPLATE_CSV.split('\r\n')[0];
    expect(header).toBe(IMPORT_COLUMNS.map((c) => c.name).join(','));
  });
});
