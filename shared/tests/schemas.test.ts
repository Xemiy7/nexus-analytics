import { describe, expect, it } from 'vitest';
import {
  dateRangeQuerySchema,
  expenseInputSchema,
  expensesQuerySchema,
  isoDateSchema,
  loginSchema,
  monthsBetweenInclusive,
  profitLossQuerySchema,
  registerSchema,
  reportsQuerySchema,
  saleInputSchema,
  updateWorkspaceSchema,
} from '../src/schemas';

describe('saleInputSchema', () => {
  const form = {
    reference: '',
    orderDate: '2026-11-02',
    orderTime: '',
    customerId: '',
    customerName: 'Walk-in Customer',
    customerEmail: '',
    status: 'paid',
    channel: 'online_store',
    notes: '',
    lines: [{ productId: '', productName: 'Mug', category: 'Kitchen', quantity: '2', unitPrice: '9.5' }],
  };

  it('turns blank form fields into "not provided" and coerces quantities', () => {
    const sale = saleInputSchema.parse(form);
    expect(sale).toMatchObject({
      reference: undefined,
      orderTime: undefined,
      customerEmail: undefined,
      notes: undefined,
    });
    expect(sale.lines[0]).toEqual({
      productId: undefined,
      productName: 'Mug',
      category: 'Kitchen',
      quantity: 2,
      unitPrice: '9.5',
    });
  });

  it('reports the customer rule together with every other field error', () => {
    const result = saleInputSchema.safeParse({
      ...form,
      customerName: '',
      reference: '-bad ref',
      lines: [{ productName: 'Mug', quantity: '1.5', unitPrice: '-1' }],
    });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((i) => i.path.join('.')).sort();
    expect(paths).toEqual(['customerName', 'lines.0.category', 'lines.0.quantity', 'lines.0.unitPrice', 'reference']);
  });

  it('accepts an existing product by id without name or category', () => {
    expect(
      saleInputSchema.safeParse({ ...form, lines: [{ productId: 'p1', quantity: 1, unitPrice: '0' }] }).success,
    ).toBe(true);
  });

  it('rejects dates before 2000 and malformed times', () => {
    const result = saleInputSchema.safeParse({ ...form, orderDate: '1999-12-31', orderTime: '25:00' });
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual(['orderDate', 'orderTime']);
  });
});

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

describe('expenseInputSchema', () => {
  const valid = { spentOn: '2026-11-30', category: 'rent', description: ' Studio rent ', amount: '1200.5' };

  it('trims text and turns blank optional fields into undefined', () => {
    const parsed = expenseInputSchema.parse({ ...valid, vendor: '  ', notes: '' });
    expect(parsed).toMatchObject({ description: 'Studio rent', amount: '1200.5' });
    expect(parsed.vendor).toBeUndefined();
    expect(parsed.notes).toBeUndefined();
  });

  it('requires a positive amount with at most two decimals', () => {
    for (const amount of ['0', '-5', '10.005', 'abc', '', '1000000.01']) {
      expect(expenseInputSchema.safeParse({ ...valid, amount }).success, amount).toBe(false);
    }
    expect(expenseInputSchema.safeParse({ ...valid, amount: '1000000' }).success).toBe(true);
  });

  it('rejects unknown categories, empty descriptions and dates before 2000', () => {
    const result = expenseInputSchema.safeParse({
      ...valid,
      category: 'yachts',
      description: ' ',
      spentOn: '1999-12-31',
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join('.')).sort();
    expect(paths).toEqual(['category', 'description', 'spentOn']);
  });
});

describe('expensesQuerySchema', () => {
  it('accepts repeated or comma-separated categories and rejects reversed dates', () => {
    expect(expensesQuerySchema.parse({ category: 'rent,marketing' }).category).toEqual(['rent', 'marketing']);
    expect(expensesQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
  });
});

describe('profitLossQuerySchema', () => {
  it('counts months across years', () => {
    expect(monthsBetweenInclusive('2025-11', '2026-02')).toBe(4);
    expect(monthsBetweenInclusive('2026-03', '2026-03')).toBe(1);
  });

  it('allows up to 24 months in order', () => {
    expect(profitLossQuerySchema.safeParse({ from: '2025-01', to: '2026-12' }).success).toBe(true);
    expect(profitLossQuerySchema.safeParse({ from: '2024-12', to: '2026-12' }).success).toBe(false);
    expect(profitLossQuerySchema.safeParse({ from: '2026-05', to: '2026-04' }).success).toBe(false);
    expect(profitLossQuerySchema.safeParse({ from: '2026-00' }).success).toBe(false);
    expect(profitLossQuerySchema.safeParse({}).success).toBe(true);
  });
});
