import { z } from 'zod';
import {
  CHANNELS,
  CURRENCIES,
  DATE_PRESETS,
  EXPENSE_CATEGORIES,
  EXPENSE_LIMITS,
  EXPENSE_SORT_FIELDS,
  GRANULARITIES,
  MAX_PAGE_SIZE,
  MAX_PNL_MONTHS,
  ORDER_REFERENCE_PATTERN,
  ORDER_STATUSES,
  REPORT_SORT_FIELDS,
  ROLES,
  SALE_LIMITS,
} from './constants';
import { parseMoneyToCents } from './money';

/* ---------------------------------- Auth --------------------------------- */

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .email('Enter a valid email address')
  .transform((v) => v.toLowerCase());

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Include at least one letter and one number');

export const nameSchema = z.string().trim().min(1, 'Name is required').max(80, 'Name is too long');

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  workspaceName: z.string().trim().min(2, 'Workspace name is too short').max(80, 'Workspace name is too long'),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // Login only checks presence: strength rules apply when a password is set, not when it is used.
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
});
export type LoginInput = z.input<typeof loginSchema>;

export const updateProfileSchema = z.object({ name: nameSchema });
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'New password must differ from the current password',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

/* -------------------------------- Date range ------------------------------ */

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format')
  .refine((v) => {
    const [y, m, d] = v.split('-').map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, 'Not a real calendar date');

const booleanString = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

export const dateRangeQuerySchema = z
  .object({
    preset: z.enum(DATE_PRESETS).default('last_30_days'),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.preset === 'custom') {
      if (!v.from)
        ctx.addIssue({ code: 'custom', path: ['from'], message: 'Start date is required for a custom range' });
      if (!v.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'End date is required for a custom range' });
      if (v.from && v.to && v.from > v.to) {
        ctx.addIssue({ code: 'custom', path: ['to'], message: 'End date must be on or after the start date' });
      }
    }
  });
export type DateRangeQuery = z.output<typeof dateRangeQuerySchema>;

export const dashboardQuerySchema = dateRangeQuerySchema.and(z.object({ compare: booleanString.default('true') }));

export const trendQuerySchema = dateRangeQuerySchema.and(
  z.object({
    granularity: z.enum(GRANULARITIES).default('day'),
    compare: booleanString.default('false'),
  }),
);

/* --------------------------------- Reports -------------------------------- */

/** Accepts `status=paid&status=completed` or `status=paid,completed`. */
function multiEnum<T extends readonly [string, ...string[]]>(values: T) {
  return z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      v === undefined ? [] : (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean),
    )
    .pipe(z.array(z.enum(values)).max(values.length));
}

export const reportsQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    q: z.string().trim().max(100, 'Search is too long').optional(),
    status: multiEnum(ORDER_STATUSES),
    channel: multiEnum(CHANNELS),
    categoryId: z.string().trim().max(40).optional(),
    sort: z.enum(REPORT_SORT_FIELDS).default('orderDate'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  })
  .superRefine((v, ctx) => {
    if (v.from && v.to && v.from > v.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'End date must be on or after the start date' });
    }
  });
export type ReportsQuery = z.output<typeof reportsQuerySchema>;

/* ------------------------------ Manual sales ------------------------------ */

/** Empty strings from form inputs mean "not provided". */
const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((v) => v || undefined);

const optionalId = z
  .string()
  .trim()
  .max(40)
  .optional()
  .transform((v) => v || undefined);

/** A non-negative amount with up to two decimals, as typed by a person (e.g. "49.9"). */
export const moneyInputSchema = z
  .string()
  .trim()
  .min(1, 'Enter an amount')
  .refine((v) => {
    const cents = parseMoneyToCents(v);
    return cents !== null && cents >= 0 && cents <= SALE_LIMITS.maxUnitPriceCents;
  }, 'Use a number from 0 to 1000000 with up to two decimals, e.g. 49.90');

export const saleLineSchema = z
  .object({
    /** An existing product. When absent, `productName` + `category` describe a product to find or create. */
    productId: optionalId,
    productName: optionalText(120, 'Product name must be at most 120 characters'),
    category: optionalText(80, 'Category must be at most 80 characters'),
    quantity: z.coerce
      .number({ invalid_type_error: 'Enter a quantity' })
      .int('Use a whole number')
      .min(1, 'Quantity must be at least 1')
      .max(SALE_LIMITS.maxQuantity, `Quantity must be at most ${SALE_LIMITS.maxQuantity}`),
    unitPrice: moneyInputSchema,
  })
  .superRefine((line, ctx) => {
    if (line.productId) return;
    if (!line.productName) {
      ctx.addIssue({ code: 'custom', path: ['productName'], message: 'Choose a product or type a new one' });
    }
    if (!line.category) {
      ctx.addIssue({ code: 'custom', path: ['category'], message: 'Category is required for a new product' });
    }
  });

/**
 * Customer fields carry a cross-field rule (an id or a name). They are validated as a separate
 * schema intersected with the rest, so this rule reports alongside every other field error
 * instead of only after all other fields are valid (Zod skips object refinements on failure).
 */
const saleCustomerSchema = z
  .object({
    customerId: optionalId,
    customerName: optionalText(120, 'Customer name must be at most 120 characters'),
    customerEmail: z
      .union([z.literal(''), emailSchema])
      .optional()
      .transform((v) => v || undefined),
  })
  .superRefine((c, ctx) => {
    if (!c.customerId && !c.customerName) {
      ctx.addIssue({ code: 'custom', path: ['customerName'], message: 'Choose a customer or type a new name' });
    }
  });

const saleFieldsSchema = z.object({
  /** Leave empty to have one generated. */
  reference: z
    .string()
    .trim()
    .max(40, 'Reference must be at most 40 characters')
    .refine(
      (v) => v === '' || ORDER_REFERENCE_PATTERN.test(v),
      'Use letters, digits or . _ - / #, starting with a letter or digit',
    )
    .optional()
    .transform((v) => v || undefined),
  /** Calendar date in the workspace timezone. "Not in the future" needs the timezone, so the API checks it. */
  orderDate: isoDateSchema.refine((v) => v >= SALE_LIMITS.minDate, 'Date must be in the year 2000 or later'),
  /** Optional local time (HH:MM). Without it the sale is placed at noon so it never shifts day. */
  orderTime: z
    .union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the HH:MM format')])
    .optional()
    .transform((v) => v || undefined),
  status: z.enum(ORDER_STATUSES, { errorMap: () => ({ message: 'Choose a status' }) }),
  channel: z.enum(CHANNELS, { errorMap: () => ({ message: 'Choose a channel' }) }),
  notes: optionalText(SALE_LIMITS.maxNotes, `Notes must be at most ${SALE_LIMITS.maxNotes} characters`),
  lines: z
    .array(saleLineSchema)
    .min(1, 'Add at least one product')
    .max(SALE_LIMITS.maxLines, `A sale can have at most ${SALE_LIMITS.maxLines} lines`),
  /** For edits: the `updatedAt` the form was loaded with. A mismatch means someone else saved first. */
  expectedUpdatedAt: z.string().datetime().optional(),
});

export const saleInputSchema = saleFieldsSchema.and(saleCustomerSchema);
export type SaleInput = z.input<typeof saleInputSchema>;
export type SaleData = z.output<typeof saleInputSchema>;

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(100, 'Search is too long').optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

/* -------------------------------- Expenses -------------------------------- */

export const expenseInputSchema = z.object({
  /** Calendar date in the workspace timezone. "Not in the future" needs the timezone, so the API checks it. */
  spentOn: isoDateSchema.refine((v) => v >= EXPENSE_LIMITS.minDate, 'Date must be in the year 2000 or later'),
  category: z.enum(EXPENSE_CATEGORIES, { errorMap: () => ({ message: 'Choose a category' }) }),
  description: z
    .string()
    .trim()
    .min(1, 'Describe the expense')
    .max(EXPENSE_LIMITS.maxDescription, `Description must be at most ${EXPENSE_LIMITS.maxDescription} characters`),
  vendor: optionalText(EXPENSE_LIMITS.maxVendor, `Vendor must be at most ${EXPENSE_LIMITS.maxVendor} characters`),
  amount: z
    .string()
    .trim()
    .min(1, 'Enter an amount')
    .refine((v) => {
      const cents = parseMoneyToCents(v);
      return cents !== null && cents > 0 && cents <= EXPENSE_LIMITS.maxAmountCents;
    }, 'Use a number above 0 and up to 1000000 with up to two decimals, e.g. 120.50'),
  notes: optionalText(EXPENSE_LIMITS.maxNotes, `Notes must be at most ${EXPENSE_LIMITS.maxNotes} characters`),
  /** For edits: the `updatedAt` the form was loaded with. A mismatch means someone else saved first. */
  expectedUpdatedAt: z.string().datetime().optional(),
});
export type ExpenseInput = z.input<typeof expenseInputSchema>;
export type ExpenseData = z.output<typeof expenseInputSchema>;

export const expensesQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    q: z.string().trim().max(100, 'Search is too long').optional(),
    category: multiEnum(EXPENSE_CATEGORIES),
    sort: z.enum(EXPENSE_SORT_FIELDS).default('spentOn'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  })
  .superRefine((v, ctx) => {
    if (v.from && v.to && v.from > v.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'End date must be on or after the start date' });
    }
  });
export type ExpensesQuery = z.output<typeof expensesQuerySchema>;

const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use the YYYY-MM format')
  .refine((v) => v >= '2000-01', 'Month must be in the year 2000 or later');

/** Number of calendar months from `from` to `to`, inclusive (YYYY-MM strings). */
export function monthsBetweenInclusive(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** Profit & Loss period. Both ends optional: the API defaults to the 12 months ending this month. */
export const profitLossQuerySchema = z
  .object({ from: monthSchema.optional(), to: monthSchema.optional() })
  .superRefine((v, ctx) => {
    if (v.from && v.to) {
      const months = monthsBetweenInclusive(v.from, v.to);
      if (months < 1) {
        ctx.addIssue({ code: 'custom', path: ['to'], message: 'End month must be on or after the start month' });
      } else if (months > MAX_PNL_MONTHS) {
        ctx.addIssue({ code: 'custom', path: ['from'], message: `Choose at most ${MAX_PNL_MONTHS} months` });
      }
    }
  });
export type ProfitLossQuery = z.output<typeof profitLossQuerySchema>;

/* --------------------------------- Imports -------------------------------- */

export const confirmImportSchema = z.object({
  importId: z.string().trim().min(1).max(40),
});

/* -------------------------------- Settings -------------------------------- */

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2, 'Workspace name is too short').max(80, 'Workspace name is too long'),
    currency: z.enum(CURRENCIES),
    timezone: z.string().trim().max(64).refine(isValidTimeZone, 'Unknown timezone'),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one setting to update');
export type UpdateWorkspaceInput = z.input<typeof updateWorkspaceSchema>;

export const updateMemberSchema = z.object({
  role: z.enum(ROLES).exclude(['owner']),
});
