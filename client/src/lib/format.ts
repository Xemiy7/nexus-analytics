/** Display formatting. Values arrive from the API already calculated; this only presents them. */

const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(value: string | number, currency: string, opts: { compact?: boolean } = {}): string {
  const key = `${currency}-${opts.compact ? 'c' : 'f'}`;
  let formatter = moneyFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      // Both bounds are explicit: ICU builds differ in their default minimum digits (e.g. "$125K"
      // on one platform and "$125.0K" on another).
      ...(opts.compact
        ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }
        : { minimumFractionDigits: 2 }),
    });
    moneyFormatters.set(key, formatter);
  }
  return formatter.format(Number(value));
}

const integer = new Intl.NumberFormat('en-US');
export const formatNumber = (value: number) => integer.format(value);

export function formatPercent(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

/** Signed percentage change, e.g. "+12.4%" or "−3.0%". */
export function formatChange(fraction: number): string {
  const pct = fraction * 100;
  const abs = Math.abs(pct);
  const text = abs >= 100 ? abs.toFixed(0) : abs.toFixed(1);
  if (pct > 0) return `+${text}%`;
  if (pct < 0) return `−${text}%`;
  return '0.0%';
}

/** Formats an instant in the workspace timezone. */
export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Calendar date (YYYY-MM-DD) of an instant in a timezone. Defaults to now. */
export function dateInZone(timeZone: string, at: Date | string = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(at),
  );
}

/** 24-hour time (HH:MM) of an instant in a timezone. */
export function timeInZone(timeZone: string, at: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(at),
  );
}

/** Formats the time of day of an instant in the workspace timezone. */
export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

export function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(iso),
  );
}

/** Formats a calendar date string (YYYY-MM-DD) without timezone shifting. */
export function formatCalendarDate(date: string, opts: { year?: boolean } = { year: true }): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    ...(opts.year ? { year: 'numeric' } : {}),
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatRange(from: string, to: string): string {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${formatCalendarDate(from, { year: !sameYear })} – ${formatCalendarDate(to)}`;
}

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
