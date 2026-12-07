import { z } from 'zod';
import {
  CHANNELS,
  CURRENCIES,
  DATE_PRESETS,
  GRANULARITIES,
  MAX_PAGE_SIZE,
  ORDER_STATUSES,
  REPORT_SORT_FIELDS,
  ROLES,
} from './constants';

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
