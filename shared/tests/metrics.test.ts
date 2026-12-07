import { describe, expect, it } from 'vitest';
import { compare, percentChange, safeRatio } from '../src/metrics';

describe('percentChange', () => {
  it('computes relative change', () => {
    expect(percentChange(150, 100)).toBeCloseTo(0.5);
    expect(percentChange(50, 100)).toBeCloseTo(-0.5);
    expect(percentChange(100, 100)).toBe(0);
  });

  it('returns null instead of Infinity/NaN when the previous period is zero', () => {
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
  });

  it('returns null for non-finite input', () => {
    expect(percentChange(Number.NaN, 10)).toBeNull();
    expect(percentChange(10, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('compare', () => {
  it('classifies the trend direction', () => {
    expect(compare(120, 100)).toEqual({ previous: 100, change: 0.2, trend: 'up' });
    expect(compare(80, 100).trend).toBe('down');
    expect(compare(100.01, 100).trend).toBe('flat');
  });

  it('reports no trend when there is no previous-period data', () => {
    expect(compare(500, 0)).toEqual({ previous: 0, change: null, trend: null });
  });
});

describe('safeRatio', () => {
  it('divides and guards zero denominators', () => {
    expect(safeRatio(3, 100)).toBeCloseTo(0.03);
    expect(safeRatio(3, 0)).toBeNull();
  });
});
