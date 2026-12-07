import type { ImportJobDto, ImportPreviewDto } from '@nexus/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { checkFile } from '../src/features/imports/checkFile';
import { renderApp } from './render';
import { API, apiError, server } from './server';

const preview: ImportPreviewDto = {
  importId: 'imp1',
  filename: 'orders.csv',
  totalRows: 3,
  acceptedRows: 2,
  rejectedRows: 1,
  acceptedOrders: 2,
  errors: [{ row: 3, column: 'quantity', message: 'Quantity must be a whole number from 1 to 10000.' }],
  errorsTruncated: false,
  previewRows: [
    {
      row: 1,
      orderReference: 'A-1',
      orderDate: '2026-11-01',
      customerName: 'Ada',
      status: 'paid',
      channel: 'online_store',
      productName: 'Mug',
      category: 'Kitchen',
      quantity: '1',
      unitPrice: '10.00',
      lineTotal: '10.00',
      valid: true,
    },
    {
      row: 2,
      orderReference: 'B-1',
      orderDate: '2026-11-01',
      customerName: 'Ben',
      status: 'paid',
      channel: 'online_store',
      productName: 'Mug',
      category: 'Kitchen',
      quantity: '2',
      unitPrice: '10.00',
      lineTotal: '20.00',
      valid: true,
    },
    {
      row: 3,
      orderReference: 'C-1',
      orderDate: '2026-11-01',
      customerName: 'Cy',
      status: 'paid',
      channel: 'online_store',
      productName: 'Mug',
      category: 'Kitchen',
      quantity: '0',
      unitPrice: '10.00',
      lineTotal: null,
      valid: false,
    },
  ],
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
};

const job: ImportJobDto = {
  id: 'imp1',
  filename: 'orders.csv',
  status: 'completed',
  totalRows: 3,
  acceptedRows: 2,
  rejectedRows: 1,
  ordersCreated: 2,
  importedBy: { id: 'u1', name: 'Morgan Ellery' },
  createdAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
};

const csv = (name = 'orders.csv', content = 'order_reference\nA-1\n') =>
  new File([content], name, { type: 'text/csv' });

describe('checkFile', () => {
  it('rejects non-CSV, empty and oversized files before upload', () => {
    expect(checkFile(new File(['x'], 'notes.txt'))).toMatch(/\.csv/);
    expect(checkFile(new File([], 'empty.csv'))).toMatch(/empty/);
    expect(checkFile(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.csv'))).toMatch(/2 MB/);
    expect(checkFile(csv())).toBeNull();
  });
});

describe('import flow', () => {
  it('previews row-level results, confirms and reports the outcome', async () => {
    let confirmedId: unknown;
    server.use(
      http.post(`${API}/imports/preview`, () => HttpResponse.json({ data: preview }, { status: 201 })),
      http.post(`${API}/imports/confirm`, async ({ request }) => {
        confirmedId = ((await request.json()) as { importId: string }).importId;
        return HttpResponse.json({ data: job });
      }),
    );
    renderApp('/imports');
    await userEvent.upload(await screen.findByLabelText('CSV file to import'), csv());

    expect(await screen.findByText('Rows to import')).toBeInTheDocument();
    expect(screen.getByText(/Quantity must be a whole number/)).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    // Line totals use the workspace currency; the expiry time uses the workspace timezone (UTC here).
    expect(screen.getByText('$20.00')).toBeInTheDocument();
    expect(screen.getByText(/expires at \d{1,2}:\d{2} [AP]M/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Import 2 orders' }));
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    expect(confirmedId).toBe('imp1');
  });

  it('shows a server rejection such as a duplicate file', async () => {
    server.use(
      http.post(`${API}/imports/preview`, () =>
        apiError(409, 'IMPORT_DUPLICATE', 'This exact file was already imported on 2026-12-01.'),
      ),
    );
    renderApp('/imports');
    await userEvent.upload(await screen.findByLabelText('CSV file to import'), csv());
    expect(await screen.findByRole('alert')).toHaveTextContent('already imported');
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument();
  });

  it('disables confirmation when nothing is importable', async () => {
    server.use(
      http.post(`${API}/imports/preview`, () =>
        HttpResponse.json(
          { data: { ...preview, acceptedRows: 0, acceptedOrders: 0, rejectedRows: 3 } },
          { status: 201 },
        ),
      ),
    );
    renderApp('/imports');
    await userEvent.upload(await screen.findByLabelText('CSV file to import'), csv());
    expect(await screen.findByRole('button', { name: 'Import 0 orders' })).toBeDisabled();
  });

  it('rejects a non-CSV file client-side without uploading', async () => {
    renderApp('/imports');
    const input = await screen.findByLabelText('CSV file to import');
    await userEvent.upload(input, new File(['x'], 'photo.png', { type: 'image/png' }), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a .csv file.');
  });
});
