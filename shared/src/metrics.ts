/**
 * Period-over-period comparison helpers shared by the API (which computes them) and the UI
 * (which labels them). A previous value of zero has no meaningful percentage change, so it
 * yields null and the UI renders "No previous-period data" instead of Infinity/NaN.
 */
export type Trend = 'up' | 'down' | 'flat';

export interface Comparison {
  /** Previous-period value, in the same unit as the metric (money metrics use a decimal string). */
  previous: number | string;
  /** Relative change as a fraction (0.125 = +12.5%), or null when the previous value is 0. */
  change: number | null;
  trend: Trend | null;
}

export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

/** Changes smaller than this (0.05%) are treated as flat to avoid noisy arrows. */
const FLAT_THRESHOLD = 0.0005;

export function compare(current: number, previous: number): Comparison {
  const change = percentChange(current, previous);
  let trend: Trend | null = null;
  if (change !== null) {
    trend = Math.abs(change) < FLAT_THRESHOLD ? 'flat' : change > 0 ? 'up' : 'down';
  }
  return { previous, change, trend };
}

/** Ratio helper that returns null instead of dividing by zero. */
export function safeRatio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return numerator / denominator;
}
