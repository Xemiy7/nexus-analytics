import type { Granularity, ResolvedRange } from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { bucketOf, bucketsForRange, localDateOf } from './dateRange';

/** Converts a Prisma Decimal (DECIMAL(12,2)) to integer cents without going through a float. */
export function decimalToCents(value: Prisma.Decimal | null | undefined): number {
  if (!value) return 0;
  return Number(value.mul(100).toFixed(0));
}

export interface SeriesRow {
  orderDate: Date;
  totalCents: number;
}

export interface SeriesBucket {
  bucket: string;
  revenueCents: number;
  orders: number;
}

/**
 * Groups qualifying orders into time buckets in the workspace timezone. Every bucket in the
 * range is present (zero-filled), so charts show gaps honestly instead of interpolating.
 */
export function buildSeries(rows: SeriesRow[], range: ResolvedRange, granularity: Granularity): SeriesBucket[] {
  const buckets = bucketsForRange(range, granularity);
  const byKey = new Map<string, SeriesBucket>(buckets.map((b) => [b, { bucket: b, revenueCents: 0, orders: 0 }]));
  for (const row of rows) {
    const key = bucketOf(localDateOf(row.orderDate, range.timezone), granularity);
    const entry = byKey.get(key);
    // Rows are queried within the range, so a miss only happens at DST/ range-edge mismatches; skip safely.
    if (!entry) continue;
    entry.revenueCents += row.totalCents;
    entry.orders += 1;
  }
  return buckets.map((b) => byKey.get(b)!);
}
