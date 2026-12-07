import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, ordersPage, server } from './server';

function captureReportQueries() {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get(`${API}/reports/orders`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      queries.push(params);
      const filtered = params.get('q') === 'nothing-matches';
      return HttpResponse.json({
        data: filtered
          ? ordersPage({ items: [], total: 0, filteredTotal: '0.00' })
          : ordersPage({ total: 60, totalPages: 3, page: Number(params.get('page') ?? 1) }),
      });
    }),
  );
  return queries;
}

describe('reports', () => {
  it('renders server-paginated orders with totals', async () => {
    renderApp('/reports');
    expect(await screen.findByText('NW-100001')).toBeInTheDocument();
    expect(screen.getByText('Ada Fictional')).toBeInTheDocument();
    const row = screen.getByText('NW-100001').closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText('Completed')).toBeInTheDocument();
  });

  it('applies filters from the URL and lets the user clear them', async () => {
    const queries = captureReportQueries();
    const { router } = renderApp('/reports?status=refunded&channel=marketplace');
    await screen.findByText('NW-100001');
    expect(queries.at(-1)?.get('status')).toBe('refunded');
    expect(queries.at(-1)?.get('channel')).toBe('marketplace');
    expect(screen.getByText('Active filters:')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() => expect(queries.at(-1)?.get('status')).toBeNull());
  });

  it('debounces search and shows an empty state', async () => {
    const queries = captureReportQueries();
    renderApp('/reports');
    await screen.findByText('NW-100001');
    await userEvent.type(screen.getByLabelText('Search orders'), 'nothing-matches');
    expect(await screen.findByText('No orders match these filters')).toBeInTheDocument();
    const searches = queries.map((q) => q.get('q')).filter(Boolean);
    expect(searches).toEqual(['nothing-matches']);
  });

  it('sorts by amount and paginates on the server', async () => {
    const queries = captureReportQueries();
    renderApp('/reports');
    await screen.findByText('NW-100001');
    await userEvent.click(screen.getByRole('button', { name: /Amount/ }));
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('total'));
    expect(queries.at(-1)?.get('dir')).toBe('desc');

    await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(queries.at(-1)?.get('page')).toBe('2'));
    expect(queries.at(-1)?.get('sort')).toBe('total');
  });
});
