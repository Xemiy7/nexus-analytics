import { describe, expect, it } from 'vitest';
import {
  formatCalendarDate,
  formatChange,
  formatMoney,
  formatPercent,
  formatRange,
  formatRelativeTime,
  formatTime,
} from '../src/lib/format';

describe('format helpers', () => {
  it('formats money from decimal strings', () => {
    expect(formatMoney('1234.5', 'USD')).toBe('$1,234.50');
    expect(formatMoney('0', 'GBP')).toBe('£0.00');
    expect(formatMoney(125000, 'USD', { compact: true })).toBe('$125K');
  });

  it('formats signed changes with a real minus sign', () => {
    expect(formatChange(0.125)).toBe('+12.5%');
    expect(formatChange(-0.03)).toBe('−3.0%');
    expect(formatChange(0)).toBe('0.0%');
    expect(formatChange(2.5)).toBe('+250%');
  });

  it('formats percentages', () => {
    expect(formatPercent(0.0312, 2)).toBe('3.12%');
  });

  it('formats calendar dates without timezone drift', () => {
    expect(formatCalendarDate('2026-01-01')).toBe('Jan 1, 2026');
    expect(formatRange('2026-11-08', '2026-12-07')).toBe('Nov 8 – Dec 7, 2026');
    expect(formatRange('2025-12-20', '2026-01-02')).toBe('Dec 20, 2025 – Jan 2, 2026');
  });

  it('formats times in the workspace timezone, not the browser timezone', () => {
    expect(formatTime('2026-12-07T16:13:00Z', 'America/New_York')).toBe('11:13 AM');
    expect(formatTime('2026-12-07T16:13:00Z', 'Europe/London')).toBe('4:13 PM');
  });

  it('formats relative times', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    expect(formatRelativeTime('2026-12-07T11:59:50Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-07T11:55:00Z', now)).toBe('5 min ago');
    expect(formatRelativeTime('2026-12-07T09:00:00Z', now)).toBe('3 h ago');
  });
});
