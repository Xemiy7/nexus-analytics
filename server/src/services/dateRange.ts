import {
  MAX_RANGE_DAYS,
  PRESET_LENGTH_DAYS,
  type DateRangeQuery,
  type Granularity,
  type ResolvedRange,
} from '@nexus/shared';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { badRequest } from '../lib/errors';

/**
 * Calendar-date arithmetic. Ranges are expressed as inclusive local dates (YYYY-MM-DD) in the
 * workspace timezone, then converted to a half-open UTC interval [startUtc, endUtc) for queries.
 * Working on date strings (not Date objects) avoids DST off-by-one errors.
 */

const DAY_MS = 86_400_000;

function toUtcMidnight(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function fromUtcMidnight(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtcMidnight(toUtcMidnight(date) + days * DAY_MS);
}

/** Inclusive number of days between two calendar dates. */
export function daysBetweenInclusive(from: string, to: string): number {
  return Math.round((toUtcMidnight(to) - toUtcMidnight(from)) / DAY_MS) + 1;
}

/** Today's calendar date in a timezone. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  return formatInTimeZone(now, timezone, 'yyyy-MM-dd');
}

/** The local calendar date of an instant in a timezone. */
export function localDateOf(instant: Date, timezone: string): string {
  return formatInTimeZone(instant, timezone, 'yyyy-MM-dd');
}

export interface QueryRange extends ResolvedRange {
  /** Inclusive start instant (local midnight of `from`). */
  startUtc: Date;
  /** Exclusive end instant (local midnight of the day after `to`). */
  endUtc: Date;
}

export function toQueryRange(range: ResolvedRange): QueryRange {
  return {
    ...range,
    startUtc: fromZonedTime(`${range.from}T00:00:00`, range.timezone),
    endUtc: fromZonedTime(`${addDays(range.to, 1)}T00:00:00`, range.timezone),
  };
}

/** Resolves a preset or custom range relative to "today" in the workspace timezone. */
export function resolveRange(query: DateRangeQuery, timezone: string, now: Date = new Date()): QueryRange {
  let from: string;
  let to: string;
  if (query.preset === 'custom') {
    if (!query.from || !query.to) throw badRequest('A custom range needs both a start and an end date.');
    from = query.from;
    to = query.to;
  } else {
    to = todayIn(timezone, now);
    from = addDays(to, -(PRESET_LENGTH_DAYS[query.preset] - 1));
  }
  const days = daysBetweenInclusive(from, to);
  if (days < 1)
    throw badRequest('The end date must be on or after the start date.', { to: ['End date is before start date'] });
  if (days > MAX_RANGE_DAYS) {
    throw badRequest(`Choose a range of at most ${MAX_RANGE_DAYS} days.`, { from: ['Range is too long'] });
  }
  return toQueryRange({ preset: query.preset, from, to, days, timezone });
}

/** The immediately preceding period of equal length (e.g. the 30 days before the last 30 days). */
export function previousRange(range: ResolvedRange): QueryRange {
  const to = addDays(range.from, -1);
  const from = addDays(to, -(range.days - 1));
  return toQueryRange({ preset: range.preset, from, to, days: range.days, timezone: range.timezone });
}

/** Monday-start week bucket for a calendar date. */
function weekStart(date: string): string {
  const dow = new Date(toUtcMidnight(date)).getUTCDay(); // 0 = Sunday
  const offset = (dow + 6) % 7;
  return addDays(date, -offset);
}

export function bucketOf(date: string, granularity: Granularity): string {
  switch (granularity) {
    case 'day':
      return date;
    case 'week':
      return weekStart(date);
    case 'month':
      return `${date.slice(0, 7)}-01`;
  }
}

/** Ordered bucket keys covering a range, so empty periods still appear as zero points. */
export function bucketsForRange(range: ResolvedRange, granularity: Granularity): string[] {
  const buckets: string[] = [];
  const seen = new Set<string>();
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const key = bucketOf(date, granularity);
    if (!seen.has(key)) {
      seen.add(key);
      buckets.push(key);
    }
  }
  return buckets;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function bucketLabel(bucket: string, granularity: Granularity): string {
  const [y, m, d] = bucket.split('-').map(Number) as [number, number, number];
  const month = MONTHS[m - 1];
  if (granularity === 'month') return `${month} ${y}`;
  if (granularity === 'week') return `Wk of ${month} ${d}`;
  return `${month} ${d}`;
}
