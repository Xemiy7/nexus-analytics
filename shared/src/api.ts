/**
 * Response contracts for /api/v1. The server builds these shapes and the client consumes them,
 * so a change here surfaces as a type error on both sides.
 *
 * Every success response is `{ data: T }`; every error response is `ApiErrorBody`.
 * Money is always a decimal string with two fraction digits (e.g. "1234.50").
 * Instants are ISO 8601 UTC strings; calendar dates are YYYY-MM-DD in the workspace timezone.
 */
import type {
  Channel,
  Currency,
  DatePreset,
  ExpenseCategory,
  Granularity,
  OrderSource,
  OrderStatus,
  Role,
} from './constants';
import type { Comparison } from './metrics';

export interface ApiSuccess<T> {
  data: T;
}

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'EMAIL_UNAVAILABLE',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'IMPORT_INVALID',
  'IMPORT_EXPIRED',
  'IMPORT_DUPLICATE',
  'STALE_UPDATE',
  'CSRF_REJECTED',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    requestId?: string;
  };
}

/* ---------------------------------- Auth --------------------------------- */

export interface UserDto {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface WorkspaceSummaryDto {
  id: string;
  name: string;
  role: Role;
  currency: Currency;
  timezone: string;
  isDemo: boolean;
}

export interface SessionDto {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
}

/* -------------------------------- Dashboard ------------------------------- */

export interface ResolvedRange {
  preset: DatePreset;
  /** Inclusive calendar dates in the workspace timezone. */
  from: string;
  to: string;
  days: number;
  timezone: string;
}

export interface MetricValue {
  /** Numeric value; for money this is a decimal string. */
  value: string | number | null;
  comparison: Comparison | null;
}

export interface DashboardSummaryDto {
  range: ResolvedRange;
  comparisonRange: ResolvedRange | null;
  currency: Currency;
  metrics: {
    totalRevenue: MetricValue & { value: string };
    totalOrders: MetricValue & { value: number };
    activeCustomers: MetricValue & { value: number };
    averageOrderValue: MetricValue & { value: string };
    /** Fraction (0.031 = 3.1%), or null when no storefront session data exists for the range. */
    conversionRate: MetricValue & { value: number | null; sessions: number; storefrontOrders: number };
  };
  /** Status mix for the range, counting every order regardless of revenue eligibility. */
  statusCounts: Record<OrderStatus, number>;
  generatedAt: string;
}

export interface TrendPoint {
  /** Bucket start date (YYYY-MM-DD, workspace timezone). */
  bucket: string;
  label: string;
  revenue: string;
  orders: number;
  previousRevenue?: string;
  previousOrders?: number;
}

export interface RevenueTrendDto {
  range: ResolvedRange;
  granularity: Granularity;
  currency: Currency;
  points: TrendPoint[];
  generatedAt: string;
}

export interface BreakdownItem {
  key: string;
  label: string;
  revenue: string;
  orders: number;
  /** Share of total revenue in the range, 0..1. */
  share: number;
}

export interface TopProduct {
  productId: string;
  name: string;
  category: string;
  unitsSold: number;
  revenue: string;
}

export interface BreakdownsDto {
  range: ResolvedRange;
  currency: Currency;
  byChannel: BreakdownItem[];
  byCategory: BreakdownItem[];
  topProducts: TopProduct[];
  generatedAt: string;
}

/* --------------------------------- Reports -------------------------------- */

export interface OrderRowDto {
  id: string;
  reference: string;
  orderDate: string;
  customer: { id: string; name: string; email: string | null };
  status: OrderStatus;
  channel: Channel;
  currency: Currency;
  itemCount: number;
  categories: string[];
  total: string;
  source: OrderSource;
}

export interface PaginatedDto<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface OrdersReportDto extends PaginatedDto<OrderRowDto> {
  /** Sum of order totals across the full filtered result (all statuses shown). */
  filteredTotal: string;
  currency: Currency;
}

export interface CategoryDto {
  id: string;
  name: string;
}

/* ---------------------------------- Sales --------------------------------- */

export interface OrderItemDto {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  category: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

export interface OrderDetailDto {
  id: string;
  reference: string;
  orderDate: string;
  status: OrderStatus;
  channel: Channel;
  currency: Currency;
  source: OrderSource;
  notes: string | null;
  customer: { id: string; name: string; email: string | null };
  items: OrderItemDto[];
  subtotal: string;
  total: string;
  importJob: { id: string; filename: string } | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  /** Send back as `expectedUpdatedAt` when saving an edit. */
  updatedAt: string;
}

export interface CustomerOptionDto {
  id: string;
  name: string;
  email: string | null;
}

export interface ProductOptionDto {
  id: string;
  name: string;
  sku: string | null;
  category: { id: string; name: string };
  /** The catalogue price, used to prefill a new sale line. */
  unitPrice: string;
}

/* --------------------------------- Imports -------------------------------- */

export type ImportStatus = 'previewed' | 'completed' | 'failed' | 'expired';

export interface ImportRowError {
  /** 1-based data row number (excluding the header line). */
  row: number;
  column?: string;
  message: string;
}

/** A parsed row as uploaded (raw cell text), plus whether it will be imported. */
export interface ImportPreviewRow {
  row: number;
  orderReference: string;
  orderDate: string;
  customerName: string;
  status: string;
  channel: string;
  productName: string;
  category: string;
  quantity: string;
  unitPrice: string;
  /** Computed line total for valid rows, otherwise null. */
  lineTotal: string | null;
  valid: boolean;
}

export interface ImportPreviewDto {
  importId: string;
  filename: string;
  totalRows: number;
  acceptedRows: number;
  rejectedRows: number;
  acceptedOrders: number;
  errors: ImportRowError[];
  /** True when more errors existed than were returned. */
  errorsTruncated: boolean;
  previewRows: ImportPreviewRow[];
  expiresAt: string;
}

export interface ImportJobDto {
  id: string;
  filename: string;
  status: ImportStatus;
  totalRows: number;
  acceptedRows: number;
  rejectedRows: number;
  ordersCreated: number;
  importedBy: { id: string; name: string };
  createdAt: string;
  completedAt: string | null;
}

/* -------------------------------- Settings -------------------------------- */

export interface WorkspaceSettingsDto {
  id: string;
  name: string;
  currency: Currency;
  timezone: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseDto {
  id: string;
  /** Calendar date (YYYY-MM-DD) in the workspace timezone. */
  spentOn: string;
  category: ExpenseCategory;
  description: string;
  vendor: string | null;
  amount: string;
  currency: Currency;
  notes: string | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpensesPageDto {
  items: ExpenseDto[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Sum of every expense matching the filters, not only this page. */
  filteredTotal: string;
  currency: Currency;
}

export interface ProfitLossMonth {
  /** YYYY-MM */
  month: string;
  label: string;
  income: string;
  expenses: string;
  /** income − expenses; negative for a loss. */
  net: string;
}

export interface ProfitLossDto {
  /** First and last month of the statement (YYYY-MM). */
  from: string;
  to: string;
  timezone: string;
  currency: Currency;
  months: ProfitLossMonth[];
  totals: {
    income: string;
    expenses: string;
    net: string;
    /** net ÷ income, or null when there is no income. */
    margin: number | null;
    /** Revenue-bearing sales counted as income. */
    sales: number;
  };
  expensesByCategory: { category: ExpenseCategory; label: string; amount: string; share: number }[];
  generatedAt: string;
}

export interface MemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: string;
  isCurrentUser: boolean;
}

export interface HealthDto {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  uptimeSeconds: number;
  version: string;
  timestamp: string;
}

export type { Granularity };
