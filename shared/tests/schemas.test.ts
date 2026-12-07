import { describe, expect, it } from 'vitest';
import {
  dateRangeQuerySchema,
  isoDateSchema,
  loginSchema,
  registerSchema,
  reportsQuerySchema,
  updateWorkspaceSchema,
} from '../src/schemas';

describe('registerSchema', () => {
  const valid = { name: 'Ada', email: ' Ada@Example.COM ', password: 'correct-horse-7', workspaceName: 'Acme' };

  it('normalises email to lowercase', () => {
    expect(registerSchema.parse(valid).email).toBe('ada@example.com');
  });

  it.each([
    ['short password', { password: 'abc123' }],
    ['password without digit', { password: 'onlyletters-here' }],
    ['invalid email', { email: 'not-an-email' }],
    ['blank name', { name: '   ' }],
  ])('rejects %s', (_label, override) => {
    expect(registerSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('requires a password without enforcing strength rules', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});

describe('isoDateSchema', () => {
  it('accepts real calendar dates only', () => {
    expect(isoDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(isoDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(isoDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(isoDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(isoDateSchema.safeParse('26-01-01').success).toBe(false);
  });
});

describe('dateRangeQuerySchema', () => {
  it('defaults to the last 30 days', () => {
    expect(dateRangeQuerySchema.parse({})).toEqual({ preset: 'last_30_days' });
  });

  it('requires both bounds for a custom range', () => {
    const result = dateRangeQuerySchema.safeParse({ preset: 'custom', from: '2026-01-01' });
    expect(result.success).toBe(false);
  });

  it('rejects an inverted custom range', () => {
    const result = dateRangeQuerySchema.safeParse({ preset: 'custom', from: '2026-02-01', to: '2026-01-01' });
    expect(result.success).toBe(false);
  });
});

describe('reportsQuerySchema', () => {
  it('applies defaults', () => {
    expect(reportsQuerySchema.parse({})).toMatchObject({
      sort: 'orderDate',
      dir: 'desc',
      page: 1,
      pageSize: 25,
      status: [],
      channel: [],
    });
  });

  it('accepts comma-separated and repeated multi-value filters', () => {
    expect(reportsQuerySchema.parse({ status: 'paid,completed' }).status).toEqual(['paid', 'completed']);
    expect(reportsQuerySchema.parse({ channel: ['marketplace', 'wholesale'] }).channel).toEqual([
      'marketplace',
      'wholesale',
    ]);
  });

  it('rejects unknown statuses and oversized pages', () => {
    expect(reportsQuerySchema.safeParse({ status: 'shipped' }).success).toBe(false);
    expect(reportsQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(reportsQuerySchema.safeParse({ sort: 'customer' }).success).toBe(false);
  });
});

describe('updateWorkspaceSchema', () => {
  it('validates timezone and currency', () => {
    expect(updateWorkspaceSchema.safeParse({ timezone: 'Africa/Lagos' }).success).toBe(true);
    expect(updateWorkspaceSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(updateWorkspaceSchema.safeParse({ currency: 'XYZ' }).success).toBe(false);
  });

  it('rejects an empty update', () => {
    expect(updateWorkspaceSchema.safeParse({}).success).toBe(false);
  });
});
