import type { SaleInput } from '@nexus/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, apiError, orderDetail, server, session } from './server';

function captureSaves() {
  const bodies: SaleInput[] = [];
  server.use(
    http.post(`${API}/orders`, async ({ request }) => {
      bodies.push((await request.json()) as SaleInput);
      return HttpResponse.json({ data: orderDetail({ id: 'o9', reference: 'S-261207-NEW1' }) }, { status: 201 });
    }),
  );
  return bodies;
}

async function pickProduct(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('combobox', { name: 'Product' }), 'Skil');
  await user.click(await screen.findByRole('option', { name: /Cast Iron Skillet/ }));
}

describe('record a sale', () => {
  it('records a sale for a new customer with a catalogue product and opens it', async () => {
    const user = userEvent.setup();
    const bodies = captureSaves();
    server.use(http.get(`${API}/catalog/customers`, () => HttpResponse.json({ data: [] })));
    const { router } = renderApp('/sales/new');

    await screen.findByRole('heading', { name: 'Record a sale' });
    await user.type(screen.getByRole('combobox', { name: 'Customer' }), 'Bea Sample');
    expect(screen.getByText('A new customer will be created.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Customer email (optional)'), 'bea@example.com');

    await pickProduct(user);
    expect(screen.getByLabelText('Category')).toHaveValue('Kitchen');
    expect(screen.getByLabelText('Unit price')).toHaveValue('55.00');
    const qty = screen.getByLabelText('Qty');
    await user.clear(qty);
    await user.type(qty, '3');
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$165.00');

    await user.click(screen.getByRole('button', { name: 'Save sale' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/o9'));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      customerName: 'Bea Sample',
      customerEmail: 'bea@example.com',
      status: 'paid',
      lines: [{ productId: 'p1', productName: 'Cast Iron Skillet', quantity: 3, unitPrice: '55.00' }],
    });
    expect(bodies[0]?.customerId).toBeUndefined();
    expect(await screen.findByText('Sale S-261207-NEW1 recorded.')).toBeInTheDocument();
  });

  it('adds new products and multiple lines, totalling exactly', async () => {
    const user = userEvent.setup();
    const bodies = captureSaves();
    server.use(http.get(`${API}/catalog/products`, () => HttpResponse.json({ data: [] })));
    renderApp('/sales/new');

    await user.type(await screen.findByRole('combobox', { name: 'Customer' }), 'Ada Fictional');
    await user.click(await screen.findByRole('option', { name: /Ada Fictional/ }));
    expect(screen.queryByLabelText('Customer email (optional)')).not.toBeInTheDocument();

    await user.type(screen.getByRole('combobox', { name: 'Product' }), 'Linen Napkin');
    await user.type(screen.getByLabelText('Category'), 'Textiles');
    await user.type(screen.getByLabelText('Unit price'), '0.10');
    await user.clear(screen.getByLabelText('Qty'));
    await user.type(screen.getByLabelText('Qty'), '3');

    await user.click(screen.getByRole('button', { name: 'Add item' }));
    const second = screen.getByRole('group', { name: 'Item 2' });
    await user.type(within(second).getByRole('combobox', { name: 'Product' }), 'Tea Towel');
    await user.type(within(second).getByLabelText('Category'), 'Textiles');
    await user.type(within(second).getByLabelText('Unit price'), '0.20');

    // 3 × 0.10 + 1 × 0.20 is exactly 0.50: cents arithmetic, no float drift.
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$0.50');

    await user.click(screen.getByRole('button', { name: 'Save sale' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      customerId: 'c1',
      lines: [
        { productName: 'Linen Napkin', category: 'Textiles', quantity: 3, unitPrice: '0.10' },
        { productName: 'Tea Towel', category: 'Textiles', quantity: 1, unitPrice: '0.20' },
      ],
    });
  });

  it('shows validation errors and sends nothing when required fields are missing', async () => {
    const user = userEvent.setup();
    const bodies = captureSaves();
    renderApp('/sales/new');

    await user.click(await screen.findByRole('button', { name: 'Save sale' }));
    expect(await screen.findByText('Some fields need attention.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Customer' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Unit price')).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toHaveLength(0);
  });

  it('maps server field errors onto the form', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/orders`, () =>
        apiError(400, 'VALIDATION_ERROR', 'Some fields need attention.', {
          reference: ['Another order already uses this reference.'],
        }),
      ),
    );
    renderApp('/sales/new');

    await user.type(await screen.findByRole('combobox', { name: 'Customer' }), 'Ada Fictional');
    await user.click(await screen.findByRole('option', { name: /Ada Fictional/ }));
    await pickProduct(user);
    await user.type(screen.getByLabelText('Reference (optional)'), 'INV-1');
    await user.click(screen.getByRole('button', { name: 'Save sale' }));

    expect(await screen.findByText('Another order already uses this reference.')).toBeInTheDocument();
    expect(screen.getByLabelText('Reference (optional)')).toHaveAttribute('aria-invalid', 'true');
  });

  it('asks before leaving with unsaved changes', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/sales/new');

    await user.type(await screen.findByRole('combobox', { name: 'Customer' }), 'Someone');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sales/new');

    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/reports'));
  });
});

describe('sale detail', () => {
  it('shows the sale with its items, source and revenue status', async () => {
    renderApp('/sales/o1');
    expect(await screen.findByRole('heading', { name: 'Sale S-261207-AB23' })).toBeInTheDocument();
    expect(screen.getByText('Entered manually')).toBeInTheDocument();
    expect(screen.getByText('Counted as revenue')).toBeInTheDocument();
    expect(screen.getByText('Paid by card')).toBeInTheDocument();
    const row = screen.getByText('Cast Iron Skillet').closest('tr') as HTMLElement;
    expect(within(row).getByText('$110.00')).toBeInTheDocument();
    expect(screen.getByTestId('sale-detail-total')).toHaveTextContent('$110.00');
  });

  it('deletes a sale after confirmation', async () => {
    const user = userEvent.setup();
    let deleted = 0;
    server.use(
      http.delete(`${API}/orders/:id`, () => {
        deleted += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/sales/o1');

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(deleted).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Delete sale' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/reports'));
    expect(deleted).toBe(1);
    expect(await screen.findByText('Sale S-261207-AB23 deleted.')).toBeInTheDocument();
  });

  it('hides delete from analysts but lets them edit', async () => {
    server.use(
      http.get(`${API}/auth/me`, () =>
        HttpResponse.json({
          data: { ...session, workspaces: session.workspaces.map((w) => ({ ...w, role: 'analyst' })) },
        }),
      ),
    );
    renderApp('/sales/o1');
    await screen.findByRole('heading', { name: 'Sale S-261207-AB23' });
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('shows a not-found error for a missing sale', async () => {
    server.use(http.get(`${API}/orders/:id`, () => apiError(404, 'NOT_FOUND', 'Order not found.')));
    renderApp('/sales/missing');
    expect(await screen.findByText('Could not load this sale')).toBeInTheDocument();
  });
});

describe('edit a sale', () => {
  it('loads the saved values and sends the version it was based on', async () => {
    const user = userEvent.setup();
    let body: SaleInput | undefined;
    server.use(
      http.put(`${API}/orders/:id`, async ({ request }) => {
        body = (await request.json()) as SaleInput;
        return HttpResponse.json({ data: orderDetail({ status: 'refunded', updatedAt: '2026-12-06T09:00:00.000Z' }) });
      }),
    );
    const { router } = renderApp('/sales/o1/edit');

    expect(await screen.findByRole('heading', { name: 'Edit sale S-261207-AB23' })).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-05');
    expect(screen.getByLabelText('Time (optional)')).toHaveValue('12:00');
    expect(screen.getByRole('combobox', { name: 'Customer' })).toHaveValue('Ada Fictional');
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$110.00');

    await user.selectOptions(screen.getByLabelText('Status'), 'refunded');
    expect(screen.getByText('Recorded, but not counted as revenue.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/o1'));
    expect(body).toMatchObject({
      status: 'refunded',
      orderDate: '2026-12-05',
      orderTime: '12:00',
      customerId: 'c1',
      expectedUpdatedAt: '2026-12-05T12:00:00.000Z',
    });
  });

  it('explains a conflicting edit instead of overwriting it', async () => {
    const user = userEvent.setup();
    server.use(
      http.put(`${API}/orders/:id`, () =>
        apiError(409, 'STALE_UPDATE', 'This sale was changed by someone else. Reload it and try again.'),
      ),
    );
    renderApp('/sales/o1/edit');

    await user.selectOptions(await screen.findByLabelText('Status'), 'completed');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Someone else saved this sale after you opened it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load the latest version' })).toBeInTheDocument();
  });
});

describe('sales links', () => {
  it('links report rows to the sale and offers Record sale', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/reports');
    await user.click(await screen.findByRole('link', { name: 'NW-100001' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/o1'));
    await user.click(screen.getByRole('link', { name: 'Record sale' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/new'));
  });
});
