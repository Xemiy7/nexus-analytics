import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, apiError, breakdowns, server, summary, trend } from './server';

const metricsRegion = () => screen.findByRole('region', { name: 'Key metrics' });
/** The revenue figure also appears in the category breakdown, so look for it inside the metric row. */
const metricsLoaded = async () => within(await metricsRegion()).findByText('$12,500.50');

describe('dashboard', () => {
  it('shows metrics calculated by the API with signed comparisons', async () => {
    renderApp('/');
    expect(await metricsLoaded()).toBeInTheDocument();
    const metrics = await metricsRegion();
    expect(within(metrics).getByText('120')).toBeInTheDocument();
    expect(within(metrics).getByText('+25.0%')).toBeInTheDocument();
    expect(within(metrics).getByText('−20.0%')).toBeInTheDocument();
    expect(within(metrics).getByText('3.12%')).toBeInTheDocument();
  });

  it('labels a zero previous period instead of showing Infinity', async () => {
    renderApp('/');
    const metrics = await metricsRegion();
    await within(metrics).findByText('80');
    expect(within(metrics).getAllByText('No previous-period data').length).toBeGreaterThan(0);
    expect(metrics.textContent).not.toMatch(/Infinity|NaN/);
  });

  it('marks the demo workspace as sample data', async () => {
    renderApp('/');
    expect(await screen.findByText(/sample data/)).toBeInTheDocument();
  });

  it('shows an error state with retry when metrics fail', async () => {
    let calls = 0;
    server.use(
      http.get(`${API}/dashboard/summary`, () => {
        calls += 1;
        return calls === 1
          ? apiError(500, 'INTERNAL_ERROR', 'Something went wrong on our side.')
          : HttpResponse.json({ data: summary });
      }),
    );
    renderApp('/');
    expect(await screen.findByText('Could not load metrics')).toBeInTheDocument();
    // The summary feeds several cards, so each shows its own retry; any one refetches the query.
    await userEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0]!);
    expect(await metricsLoaded()).toBeInTheDocument();
    expect(screen.queryByText('Could not load metrics')).not.toBeInTheDocument();
  });

  it('shows empty states for a period without orders', async () => {
    server.use(
      http.get(`${API}/dashboard/revenue-trend`, () =>
        HttpResponse.json({
          data: { ...trend, points: trend.points.map((p) => ({ ...p, revenue: '0.00', orders: 0 })) },
        }),
      ),
      http.get(`${API}/dashboard/breakdowns`, () =>
        HttpResponse.json({ data: { ...breakdowns, byChannel: [], byCategory: [], topProducts: [] } }),
      ),
    );
    renderApp('/');
    expect((await screen.findAllByText('No revenue in this period')).length).toBeGreaterThan(0);
    expect(screen.getByText('No product sales in this period')).toBeInTheDocument();
  });

  it('requests the chosen preset and keeps it in the URL', async () => {
    const presets: string[] = [];
    server.use(
      http.get(`${API}/dashboard/summary`, ({ request }) => {
        presets.push(new URL(request.url).searchParams.get('preset') ?? '');
        return HttpResponse.json({ data: summary });
      }),
    );
    const { router } = renderApp('/');
    await metricsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(presets).toContain('last_7_days'));
    expect(router.state.location.search).toBe('?preset=last_7_days');
  });

  it('turns the comparison off', async () => {
    const compares: string[] = [];
    server.use(
      http.get(`${API}/dashboard/summary`, ({ request }) => {
        compares.push(new URL(request.url).searchParams.get('compare') ?? '');
        return HttpResponse.json({ data: summary });
      }),
    );
    renderApp('/');
    await metricsLoaded();
    await userEvent.click(screen.getByLabelText('Compare to previous period'));
    await waitFor(() => expect(compares).toContain('false'));
  });

  it('can show the revenue trend as a table', async () => {
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Table' }));
    const table = await screen.findByRole('table', { name: 'Revenue and orders by period' });
    expect(within(table).getByText('Dec 6')).toBeInTheDocument();
    expect(within(table).getByText('$400.00')).toBeInTheDocument();
  });
});
