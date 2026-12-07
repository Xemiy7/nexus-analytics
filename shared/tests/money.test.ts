import { describe, expect, it } from 'vitest';
import { averageCents, centsToDecimal, lineTotalCents, parseMoneyToCents } from '../src/money';

describe('parseMoneyToCents', () => {
  it.each([
    ['0', 0],
    ['12', 1200],
    ['12.5', 1250],
    ['12.50', 1250],
    ['0.07', 7],
    ['  49.90 ', 4990],
    ['-3.10', -310],
    ['999999999.99', 99_999_999_999],
  ])('parses %j as %d cents', (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected);
  });

  it.each(['', 'abc', '1,000.00', '$5', '1.234', '1e3', '.50', '12.', '1000000000.00'])('rejects %j', (input) => {
    expect(parseMoneyToCents(input)).toBeNull();
  });
});

describe('centsToDecimal', () => {
  it('formats cents with two fraction digits', () => {
    expect(centsToDecimal(0)).toBe('0.00');
    expect(centsToDecimal(7)).toBe('0.07');
    expect(centsToDecimal(123456)).toBe('1234.56');
    expect(centsToDecimal(-310)).toBe('-3.10');
  });

  it('round-trips with parseMoneyToCents', () => {
    for (const value of ['0.01', '19.99', '250.00', '1048575.35']) {
      expect(centsToDecimal(parseMoneyToCents(value)!)).toBe(value);
    }
  });

  it('rejects non-integer cents', () => {
    expect(() => centsToDecimal(1.5)).toThrow(RangeError);
  });
});

describe('currency-safe arithmetic', () => {
  it('sums values exactly where binary floats would drift', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    const cents = ['0.10', '0.20'].map((v) => parseMoneyToCents(v)!).reduce((a, b) => a + b, 0);
    expect(centsToDecimal(cents)).toBe('0.30');
  });

  it('computes line totals from unit price and quantity', () => {
    expect(lineTotalCents(4990, 3)).toBe(14970);
    expect(() => lineTotalCents(4990, 1.5)).toThrow(RangeError);
  });

  it('averages without dividing by zero', () => {
    expect(averageCents(10000, 3)).toBe(3333);
    expect(averageCents(10001, 2)).toBe(5001);
    expect(averageCents(5000, 0)).toBe(0);
  });
});
