import type {
  BreakdownsDto,
  DashboardSummaryDto,
  OrderDetailDto,
  OrdersReportDto,
  RevenueTrendDto,
  SessionDto,
} from '@nexus/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

export const API = 'http://localhost:3000/api/v1';

export const session: SessionDto = {
  user: { id: 'u1', name: 'Morgan Ellery', email: 'demo@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
  workspaces: [
    { id: 'ws1', name: 'Northwind Home & Living', role: 'owner', currency: 'USD', timezone: 'UTC', isDemo: true },
  ],
};

const range = { preset: 'last_30_days' as const, from: '2026-11-08', to: '2026-12-07', days: 30, timezone: 'UTC' };

export const summary: DashboardSummaryDto = {
  range,
  comparisonRange: { ...range, from: '2026-10-09', to: '2026-11-07' },
  currency: 'USD',
  metrics: {
    totalRevenue: { value: '12500.50', comparison: { previous: '10000.00', change: 0.25005, trend: 'up' } },
    totalOrders: { value: 120, comparison: { previous: 150, change: -0.2, trend: 'down' } },
    activeCustomers: { value: 80, comparison: { previous: 0, change: null, trend: null } },
    averageOrderValue: { value: '104.17', comparison: { previous: '66.67', change: 0.5625, trend: 'up' } },
    conversionRate: { value: 0.0312, sessions: 3000, storefrontOrders: 94, comparison: null },
  },
  statusCounts: { pending: 3, paid: 10, processing: 5, completed: 105, cancelled: 4, refunded: 6 },
  generatedAt: new Date().toISOString(),
};

export const trend: RevenueTrendDto = {
  range,
  granularity: 'day',
  currency: 'USD',
  points: [
    { bucket: '2026-12-06', label: 'Dec 6', revenue: '400.00', orders: 4 },
    { bucket: '2026-12-07', label: 'Dec 7', revenue: '250.50', orders: 2 },
  ],
  generatedAt: new Date().toISOString(),
};

export const breakdowns: BreakdownsDto = {
  range,
  currency: 'USD',
  byChannel: [
    { key: 'online_store', label: 'Online store', revenue: '8000.00', orders: 70, share: 0.64 },
    { key: 'marketplace', label: 'Marketplace', revenue: '4500.50', orders: 50, share: 0.36 },
  ],
  byCategory: [{ key: 'c1', label: 'Kitchen', revenue: '12500.50', orders: 120, share: 1 }],
  topProducts: [{ productId: 'p1', name: 'Cast Iron Skillet', category: 'Kitchen', unitsSold: 40, revenue: '2200.00' }],
  generatedAt: new Date().toISOString(),
};

export function ordersPage(overrides: Partial<OrdersReportDto> = {}): OrdersReportDto {
  return {
    items: [
      {
        id: 'o1',
        reference: 'NW-100001',
        orderDate: '2026-12-07T10:00:00.000Z',
        customer: { id: 'c1', name: 'Ada Fictional', email: 'ada@example.com' },
        status: 'completed',
        channel: 'online_store',
        currency: 'USD',
        source: 'seed',
        itemCount: 2,
        categories: ['Kitchen'],
        total: '99.90',
      },
    ],
    page: 1,
    pageSize: 25,
    total: 1,
    totalPages: 1,
    filteredTotal: '99.90',
    currency: 'USD',
    ...overrides,
  };
}

export function orderDetail(overrides: Partial<OrderDetailDto> = {}): OrderDetailDto {
  return {
    id: 'o1',
    reference: 'S-261207-AB23',
    orderDate: '2026-12-05T12:00:00.000Z',
    status: 'paid',
    channel: 'online_store',
    currency: 'USD',
    source: 'manual',
    notes: 'Paid by card',
    customer: { id: 'c1', name: 'Ada Fictional', email: 'ada@example.com' },
    items: [
      {
        id: 'i1',
        productId: 'p1',
        productName: 'Cast Iron Skillet',
        sku: 'KIT-CIS-01',
        category: 'Kitchen',
        quantity: 2,
        unitPrice: '55.00',
        lineTotal: '110.00',
      },
    ],
    subtotal: '110.00',
    total: '110.00',
    importJob: null,
    createdBy: { id: 'u1', name: 'Morgan Ellery' },
    createdAt: '2026-12-05T12:00:00.000Z',
    updatedAt: '2026-12-05T12:00:00.000Z',
    ...overrides,
  };
}

/** Default happy-path handlers for a signed-in demo owner. Tests override per case. */
export const handlers = [
  http.get(`${API}/auth/me`, () => HttpResponse.json({ data: session })),
  http.get(`${API}/dashboard/summary`, () => HttpResponse.json({ data: summary })),
  http.get(`${API}/dashboard/revenue-trend`, () => HttpResponse.json({ data: trend })),
  http.get(`${API}/dashboard/breakdowns`, () => HttpResponse.json({ data: breakdowns })),
  http.get(`${API}/reports/orders`, () => HttpResponse.json({ data: ordersPage() })),
  http.get(`${API}/reports/categories`, () => HttpResponse.json({ data: [{ id: 'c1', name: 'Kitchen' }] })),
  http.get(`${API}/imports`, () => HttpResponse.json({ data: [] })),
  http.get(`${API}/orders/:id`, () => HttpResponse.json({ data: orderDetail() })),
  http.get(`${API}/catalog/customers`, () =>
    HttpResponse.json({ data: [{ id: 'c1', name: 'Ada Fictional', email: 'ada@example.com' }] }),
  ),
  http.get(`${API}/catalog/products`, () =>
    HttpResponse.json({
      data: [
        {
          id: 'p1',
          name: 'Cast Iron Skillet',
          sku: 'KIT-CIS-01',
          category: { id: 'c1', name: 'Kitchen' },
          unitPrice: '55.00',
        },
      ],
    }),
  ),
];

export const server = setupServer(...handlers);

export function apiError(status: number, code: string, message: string, fieldErrors?: Record<string, string[]>) {
  return HttpResponse.json({ error: { code, message, ...(fieldErrors ? { fieldErrors } : {}) } }, { status });
}
