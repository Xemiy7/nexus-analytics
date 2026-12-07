import { describe, expect, it } from 'vitest';
import { buildSeries } from '../../src/services/aggregate';
import {
  addDays,
  bucketLabel,
  bucketOf,
  bucketsForRange,
  daysBetweenInclusive,
  previousRange,
  resolveRange,
  todayIn,
} from '../../src/services/dateRange';

const NOW = new Date('2026-03-15T03:30:00Z');

describe('calendar arithmetic', () => {
  it('adds days across month and leap-year boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('counts inclusive days', () => {
    expect(daysBetweenInclusive('2026-03-01', '2026-03-01')).toBe(1);
    expect(daysBetweenInclusive('2026-03-01', '2026-03-31')).toBe(31);
  });

  it('resolves "today" in the workspace timezone, not the server timezone', () => {
    // 03:30 UTC on Mar 15 is still Mar 14 in New York.
    expect(todayIn('UTC', NOW)).toBe('2026-03-15');
    expect(todayIn('America/New_York', NOW)).toBe('2026-03-14');
    expect(todayIn('Asia/Tokyo', NOW)).toBe('2026-03-15');
  });
});

describe('resolveRange', () => {
  it('builds an inclusive preset ending today', () => {
    const range = resolveRange({ preset: 'last_7_days' }, 'UTC', NOW);
    expect(range).toMatchObject({ from: '2026-03-09', to: '2026-03-15', days: 7 });
    expect(range.startUtc.toISOString()).toBe('2026-03-09T00:00:00.000Z');
    expect(range.endUtc.toISOString()).toBe('2026-03-16T00:00:00.000Z');
  });

  it('converts local midnights to UTC, including across a DST change', () => {
    // US DST starts on 2026-03-08: offsets are -05:00 before and -04:00 after.
    const range = resolveRange({ preset: 'custom', from: '2026-03-07', to: '2026-03-09' }, 'America/New_York', NOW);
    expect(range.startUtc.toISOString()).toBe('2026-03-07T05:00:00.000Z');
    expect(range.endUtc.toISOString()).toBe('2026-03-10T04:00:00.000Z');
    expect(range.days).toBe(3);
  });

  it('rejects ranges longer than the maximum', () => {
    expect(() => resolveRange({ preset: 'custom', from: '2020-01-01', to: '2026-01-01' }, 'UTC', NOW)).toThrow(
      /at most/,
    );
  });

  it('rejects inverted custom ranges', () => {
    expect(() => resolveRange({ preset: 'custom', from: '2026-02-02', to: '2026-02-01' }, 'UTC', NOW)).toThrow();
  });
});

describe('previousRange', () => {
  it('returns the immediately preceding period of equal length', () => {
    const range = resolveRange({ preset: 'last_30_days' }, 'UTC', NOW);
    const prev = previousRange(range);
    expect(prev).toMatchObject({ from: '2026-01-15', to: '2026-02-13', days: 30 });
    expect(prev.endUtc.getTime()).toBe(range.startUtc.getTime());
  });
});

describe('buckets', () => {
  it('maps dates to day, Monday-start week and month buckets', () => {
    expect(bucketOf('2026-03-15', 'day')).toBe('2026-03-15');
    expect(bucketOf('2026-03-15', 'week')).toBe('2026-03-09'); // Sunday → previous Monday
    expect(bucketOf('2026-03-09', 'week')).toBe('2026-03-09');
    expect(bucketOf('2026-03-15', 'month')).toBe('2026-03-01');
  });

  it('lists every bucket in a range, in order', () => {
    const range = resolveRange({ preset: 'custom', from: '2026-01-30', to: '2026-03-02' }, 'UTC', NOW);
    expect(bucketsForRange(range, 'month')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
    expect(bucketsForRange(range, 'day')).toHaveLength(32);
  });

  it('formats labels', () => {
    expect(bucketLabel('2026-03-09', 'day')).toBe('Mar 9');
    expect(bucketLabel('2026-03-09', 'week')).toBe('Wk of Mar 9');
    expect(bucketLabel('2026-03-01', 'month')).toBe('Mar 2026');
  });
});

describe('buildSeries', () => {
  const range = resolveRange({ preset: 'custom', from: '2026-03-01', to: '2026-03-03' }, 'America/New_York', NOW);

  it('zero-fills empty buckets and assigns orders by local date', () => {
    const series = buildSeries(
      [
        // 2026-03-02 01:00 UTC is still Mar 1 in New York.
        { orderDate: new Date('2026-03-02T01:00:00Z'), totalCents: 1000 },
        { orderDate: new Date('2026-03-01T15:00:00Z'), totalCents: 250 },
        { orderDate: new Date('2026-03-03T20:00:00Z'), totalCents: 5 },
      ],
      range,
      'day',
    );
    expect(series).toEqual([
      { bucket: '2026-03-01', revenueCents: 1250, orders: 2 },
      { bucket: '2026-03-02', revenueCents: 0, orders: 0 },
      { bucket: '2026-03-03', revenueCents: 5, orders: 1 },
    ]);
  });

  it('returns all-zero buckets for an empty dataset', () => {
    expect(buildSeries([], range, 'day').every((b) => b.orders === 0 && b.revenueCents === 0)).toBe(true);
  });
});
