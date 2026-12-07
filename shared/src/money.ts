/**
 * Decimal-safe money helpers.
 *
 * Money is stored as DECIMAL(12,2) in MySQL and transported as a decimal string ("1234.50").
 * All arithmetic in the API happens on integer minor units (cents), never on binary floats,
 * so sums such as 0.10 + 0.20 are exact.
 */

const MONEY_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/** Largest amount representable by DECIMAL(12,2). */
export const MAX_MONEY_CENTS = 99_999_999_999;

/**
 * Parses a decimal money string into integer cents. Returns null when the input is not a
 * plain decimal with at most two fraction digits (no thousands separators, exponents or symbols).
 */
export function parseMoneyToCents(input: string): number | null {
  const match = MONEY_PATTERN.exec(input.trim());
  if (!match) return null;
  const [, sign, whole = '0', fraction = ''] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_MONEY_CENTS) return null;
  return sign ? -cents : cents;
}

/** Formats integer cents as a canonical decimal string with exactly two fraction digits. */
export function centsToDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Invalid cents value: ${cents}`);
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/** Multiplies a unit price (cents) by an integer quantity. */
export function lineTotalCents(unitPriceCents: number, quantity: number): number {
  if (!Number.isInteger(quantity)) throw new RangeError('Quantity must be an integer');
  return unitPriceCents * quantity;
}

/** Average of a cents total over a count, rounded half-up to the cent. Zero count yields 0. */
export function averageCents(totalCents: number, count: number): number {
  if (count <= 0) return 0;
  return Math.round(totalCents / count);
}
