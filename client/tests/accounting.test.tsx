import type { ExpenseDto, ExpenseInput, ExpensesPageDto, ProfitLossDto } from '@nexus/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { dateInZone } from '../src/lib/format';
import { renderApp } from './render';
import { API, apiError, server, session } from './server';

const expense = (overrides: Partial<ExpenseDto> = {}): ExpenseDto => ({
  id: 'e1',
  spentOn: '2026-11-03',
  category: 'rent',
  description: 'Warehouse rent',
  vendor: 'Harlow Street Properties',
  amount: '1450.00',
  currency: 'USD',
  notes: null,
  createdBy: { id: 'u1', name: 'Morgan Ellery' },
  createdAt: '2026-11-03T10:00:00.000Z',
  updatedAt: '2026-11-03T10:00:00.000Z',
  ...overrides,
});

const page = (items: ExpenseDto[], overrides: Partial<ExpensesPageDto> = {}): ExpensesPageDto => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  totalPages: 1,
  filteredTotal: items.reduce((s, e) => s + Number(e.amount), 0).toFixed(2),
  currency: 'USD',
  ...overrides,
});

const pnl = (overrides: Partial<ProfitLossDto> = {}): ProfitLossDto => ({
  from: '2026-10',
  to: '2026-12',
  timezone: 'UTC',
  currency: 'USD',
  months: [
    { month: '2026-10', label: 'Oct 2026', income: '1000.00', expenses: '400.00', net: '600.00' },
    { month: '2026-11', label: 'Nov 2026', income: '500.00', expenses: '800.00', net: '-300.00' },
    { month: '2026-12', label: 'Dec 2026', income: '250.50', expenses: '0.00', net: '250.50' },
  ],
  totals: { income: '1750.50', expenses: '1200.00', net: '550.50', margin: 550.5 / 1750.5, sales: 42 },
  expensesByCategory: [
    { category: 'rent', label: 'Rent', amount: '900.00', share: 0.75 },
    { category: 'marketing', label: 'Marketing & ads', amount: '300.00', share: 0.25 },
  ],
  generatedAt: new Date().toISOString(),
  ...overrides,
});

function asRole(role: 'owner' | 'admin' | 'analyst') {
  server.use(
    http.get(`${API}/auth/me`, () =>
      HttpResponse.json({ data: { ...session, workspaces: session.workspaces.map((w) => ({ ...w, role })) } }),
    ),
  );
}

describe('expenses ledger', () => {
  it('lists expenses with the filtered total and puts filters in the URL and the query', async () => {
    const user = userEvent.setup();
    const queries: URLSearchParams[] = [];
    server.use(
      http.get(`${API}/expenses`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json({
          data: page([
            expense(),
            expense({
              id: 'e2',
              description: 'Search ads',
              vendor: 'Lumen Ads',
              category: 'marketing',
              amount: '99.50',
            }),
          ]),
        });
      }),
    );
    const { router } = renderApp('/expenses');

    expect(await screen.findByRole('link', { name: 'Warehouse rent' })).toBeInTheDocument();
    expect(screen.getByText('Harlow Street Properties')).toBeInTheDocument();
    expect(screen.getByTestId('expenses-total')).toHaveTextContent('$1,549.50');

    await user.selectOptions(screen.getByLabelText('Category'), 'marketing');
    await waitFor(() => expect(router.state.location.search).toBe('?category=marketing'));
    await waitFor(() => expect(queries.at(-1)?.get('category')).toBe('marketing'));
  });

  it('shows a call to action when nothing has been recorded', async () => {
    const user = userEvent.setup();
    server.use(http.get(`${API}/expenses`, () => HttpResponse.json({ data: page([]) })));
    const { router } = renderApp('/expenses');
    expect(await screen.findByText('No expenses yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add your first expense' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/expenses/new'));
  });

  it('shows an error state with retry', async () => {
    server.use(http.get(`${API}/expenses`, () => apiError(500, 'INTERNAL_ERROR', 'Boom')));
    renderApp('/expenses');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('add and edit an expense', () => {
  it('records an expense and returns to the ledger', async () => {
    const user = userEvent.setup();
    let body: ExpenseInput | undefined;
    server.use(
      http.get(`${API}/expenses`, () => HttpResponse.json({ data: page([]) })),
      http.post(`${API}/expenses`, async ({ request }) => {
        body = (await request.json()) as ExpenseInput;
        return HttpResponse.json({ data: expense({ description: 'Courier invoice' }) }, { status: 201 });
      }),
    );
    const { router } = renderApp('/expenses/new');

    await screen.findByRole('heading', { name: 'Add an expense' });
    expect(screen.getByLabelText('Date')).toHaveValue(dateInZone('UTC'));
    await user.type(screen.getByLabelText('Amount'), '84.20');
    await user.selectOptions(screen.getByLabelText('Category'), 'shipping');
    await user.type(screen.getByLabelText('Vendor (optional)'), 'Parcelwing Couriers');
    await user.type(screen.getByLabelText('Description'), 'Courier invoice');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/expenses'));
    expect(body).toMatchObject({
      spentOn: dateInZone('UTC'),
      category: 'shipping',
      description: 'Courier invoice',
      vendor: 'Parcelwing Couriers',
      amount: '84.20',
    });
    expect(await screen.findByText('Expense "Courier invoice" recorded.')).toBeInTheDocument();
  });

  it('validates before sending', async () => {
    const user = userEvent.setup();
    let posted = false;
    server.use(
      http.post(`${API}/expenses`, () => {
        posted = true;
        return HttpResponse.json({ data: expense() }, { status: 201 });
      }),
    );
    renderApp('/expenses/new');
    await user.type(await screen.findByLabelText('Amount'), '12.345');
    await user.click(screen.getByRole('button', { name: 'Save expense' }));

    expect(await screen.findByText('Some fields need attention.')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Category')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Description')).toHaveAttribute('aria-invalid', 'true');
    expect(posted).toBe(false);
  });

  it('edits with the loaded version and maps server field errors', async () => {
    const user = userEvent.setup();
    let body: ExpenseInput | undefined;
    server.use(
      http.get(`${API}/expenses/:id`, () => HttpResponse.json({ data: expense() })),
      http.put(`${API}/expenses/:id`, async ({ request }) => {
        body = (await request.json()) as ExpenseInput;
        return apiError(400, 'VALIDATION_ERROR', 'Some fields need attention.', {
          spentOn: ['The expense date cannot be in the future.'],
        });
      }),
    );
    renderApp('/expenses/e1');

    expect(await screen.findByRole('heading', { name: 'Edit expense' })).toBeInTheDocument();
    expect(screen.getByText(/Recorded by Morgan Ellery/)).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('1450.00');
    await user.clear(screen.getByLabelText('Amount'));
    await user.type(screen.getByLabelText('Amount'), '1500');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('The expense date cannot be in the future.')).toBeInTheDocument();
    expect(body).toMatchObject({ amount: '1500', expectedUpdatedAt: '2026-11-03T10:00:00.000Z' });
  });

  it('explains a conflicting edit', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`${API}/expenses/:id`, () => HttpResponse.json({ data: expense() })),
      http.put(`${API}/expenses/:id`, () => apiError(409, 'STALE_UPDATE', 'Changed by someone else.')),
    );
    renderApp('/expenses/e1');
    await user.type(await screen.findByLabelText('Description'), ' (March)');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Someone else saved this expense after you opened it/)).toBeInTheDocument();
  });

  it('deletes after confirmation', async () => {
    const user = userEvent.setup();
    let deleted = 0;
    server.use(
      http.get(`${API}/expenses`, () => HttpResponse.json({ data: page([]) })),
      http.get(`${API}/expenses/:id`, () => HttpResponse.json({ data: expense() })),
      http.delete(`${API}/expenses/:id`, () => {
        deleted += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/expenses/e1');
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete expense' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/expenses'));
    expect(deleted).toBe(1);
  });

  it('hides delete from analysts', async () => {
    asRole('analyst');
    server.use(http.get(`${API}/expenses/:id`, () => HttpResponse.json({ data: expense() })));
    renderApp('/expenses/e1');
    await screen.findByRole('heading', { name: 'Edit expense' });
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });
});

describe('profit and loss', () => {
  it('shows totals, a loss month and the category breakdown', async () => {
    server.use(http.get(`${API}/accounting/profit-loss`, () => HttpResponse.json({ data: pnl() })));
    renderApp('/profit-loss');

    const totals = await screen.findByRole('region', { name: 'Totals for the period' });
    expect(within(totals).getByText('$1,750.50')).toBeInTheDocument();
    expect(within(totals).getByText('42 sales')).toBeInTheDocument();
    expect(within(totals).getByText('Net profit')).toBeInTheDocument();
    expect(within(totals).getByText('$550.50')).toBeInTheDocument();
    expect(within(totals).getByText('31.4%')).toBeInTheDocument();

    const statement = screen.getByRole('table', { name: 'Income, expenses and net profit by month' });
    const nov = within(statement).getByRole('row', { name: /Nov 2026/ });
    expect(within(nov).getByText('−$300.00')).toBeInTheDocument();
    expect(within(nov).getByText('(loss)')).toBeInTheDocument();
    expect(screen.getByTestId('pnl-net-total')).toHaveTextContent('$550.50');
    expect(screen.getByRole('link', { name: 'Rent' })).toHaveAttribute(
      'href',
      '/expenses?category=rent&from=2026-10-01',
    );
  });

  it('labels a net loss and a missing margin', async () => {
    server.use(
      http.get(`${API}/accounting/profit-loss`, () =>
        HttpResponse.json({
          data: pnl({
            months: [{ month: '2026-12', label: 'Dec 2026', income: '0.00', expenses: '80.00', net: '-80.00' }],
            totals: { income: '0.00', expenses: '80.00', net: '-80.00', margin: null, sales: 0 },
          }),
        }),
      ),
    );
    renderApp('/profit-loss');
    const totals = await screen.findByRole('region', { name: 'Totals for the period' });
    expect(within(totals).getByText('Net loss')).toBeInTheDocument();
    expect(within(totals).getByText('−$80.00')).toBeInTheDocument();
    expect(within(totals).getByText('No income in this period')).toBeInTheDocument();
  });

  it('switches period and sends the months to the API', async () => {
    const user = userEvent.setup();
    const queries: URLSearchParams[] = [];
    server.use(
      http.get(`${API}/accounting/profit-loss`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json({ data: pnl() });
      }),
    );
    const { router } = renderApp('/profit-loss');
    await screen.findByRole('region', { name: 'Totals for the period' });
    expect(queries[0]?.get('from')).toBeNull();

    await user.selectOptions(screen.getByLabelText('Period'), 'last_year');
    await waitFor(() => expect(router.state.location.search).toBe('?period=last_year'));
    const year = Number(dateInZone('UTC').slice(0, 4)) - 1;
    await waitFor(() => expect(queries.at(-1)?.get('from')).toBe(`${year}-01`));
    expect(queries.at(-1)?.get('to')).toBe(`${year}-12`);
  });

  it('warns about an invalid custom period instead of requesting it', async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      http.get(`${API}/accounting/profit-loss`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json({ data: pnl() });
      }),
    );
    renderApp('/profit-loss?period=custom&from=2026-06&to=2026-02');
    expect(await screen.findByText('The end month must be on or after the start month.')).toBeInTheDocument();
    await screen.findByRole('region', { name: 'Totals for the period' });
    expect(queries.every((q) => q.get('from') === null)).toBe(true);
  });

  it('shows an empty state when nothing was recorded', async () => {
    server.use(
      http.get(`${API}/accounting/profit-loss`, () =>
        HttpResponse.json({
          data: pnl({
            months: [{ month: '2026-12', label: 'Dec 2026', income: '0.00', expenses: '0.00', net: '0.00' }],
            totals: { income: '0.00', expenses: '0.00', net: '0.00', margin: null, sales: 0 },
            expensesByCategory: [],
          }),
        }),
      ),
    );
    renderApp('/profit-loss');
    expect(await screen.findByText('Nothing recorded in this period')).toBeInTheDocument();
  });
});
