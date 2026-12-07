/**
 * Domain vocabulary shared by the API and the UI.
 *
 * Revenue policy (applied identically by every card, chart, breakdown and report total):
 *   - An order counts towards revenue, order count, customers and AOV only when its
 *     status is one of REVENUE_STATUSES (paid, processing, completed).
 *   - `pending` orders are not yet paid, so they are excluded.
 *   - `cancelled` orders never generated revenue, so they are excluded.
 *   - `refunded` orders were fully refunded, so they are excluded (revenue is reported net of refunds,
 *     attributed to the original order date).
 */
export const ORDER_STATUSES = ['pending', 'paid', 'processing', 'completed', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const REVENUE_STATUSES = ['paid', 'processing', 'completed'] as const satisfies readonly OrderStatus[];

export function isRevenueStatus(status: OrderStatus): boolean {
  return (REVENUE_STATUSES as readonly OrderStatus[]).includes(status);
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  processing: 'Processing',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const CHANNELS = ['online_store', 'mobile_app', 'marketplace', 'wholesale'] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  online_store: 'Online store',
  mobile_app: 'Mobile app',
  marketplace: 'Marketplace',
  wholesale: 'Wholesale',
};

/**
 * Channels whose orders originate from tracked storefront sessions. Conversion rate is
 * defined as qualifying storefront orders / storefront sessions, so marketplace and
 * wholesale orders (which have no session data) are deliberately excluded from it.
 */
export const STOREFRONT_CHANNELS = ['online_store', 'mobile_app'] as const satisfies readonly Channel[];

export const ROLES = ['owner', 'admin', 'analyst'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  analyst: 'Analyst',
};

/** Capabilities granted to each role. The server enforces these; the UI only mirrors them. */
export const PERMISSIONS = {
  viewData: ['owner', 'admin', 'analyst'],
  exportData: ['owner', 'admin', 'analyst'],
  importData: ['owner', 'admin', 'analyst'],
  /** Record and edit sales by hand. */
  recordSales: ['owner', 'admin', 'analyst'],
  /** Deleting a sale removes revenue history, so it is limited to owners and admins. */
  deleteSales: ['owner', 'admin'],
  /** Record and edit expenses. */
  recordExpenses: ['owner', 'admin', 'analyst'],
  /** Deleting an expense changes reported profit, so it is limited to owners and admins. */
  deleteExpenses: ['owner', 'admin'],
  editWorkspace: ['owner', 'admin'],
  manageMembers: ['owner', 'admin'],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'NGN', 'CAD', 'AUD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const DATE_PRESETS = ['last_7_days', 'last_30_days', 'last_90_days', 'custom'] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  last_7_days: 'Last 7 days',
  last_30_days: 'Last 30 days',
  last_90_days: 'Last 90 days',
  custom: 'Custom range',
};

export const PRESET_LENGTH_DAYS: Record<Exclude<DatePreset, 'custom'>, number> = {
  last_7_days: 7,
  last_30_days: 30,
  last_90_days: 90,
};

/** Longest range a dashboard or report query may span. */
export const MAX_RANGE_DAYS = 731;

export const GRANULARITIES = ['day', 'week', 'month'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export const REPORT_SORT_FIELDS = ['orderDate', 'total', 'status'] as const;
export type ReportSortField = (typeof REPORT_SORT_FIELDS)[number];

export const MAX_PAGE_SIZE = 100;

export const IMPORT_LIMITS = {
  maxFileBytes: 2 * 1024 * 1024,
  maxRows: 5000,
  previewRows: 50,
  previewTtlMinutes: 60,
} as const;

export const ORDER_SOURCES = ['manual', 'import', 'seed'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  manual: 'Entered manually',
  import: 'CSV import',
  seed: 'Demo data',
};

/** Order references: 1–40 letters, digits or . _ - / #, starting with a letter or digit. */
export const ORDER_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\-/#]{0,39}$/;

/** Limits shared by manual sale entry and CSV import. */
export const SALE_LIMITS = {
  maxLines: 100,
  maxQuantity: 10_000,
  /** 1,000,000.00 */
  maxUnitPriceCents: 100_000_000,
  maxNotes: 500,
  /** Earliest accepted order date. */
  minDate: '2000-01-01',
} as const;

/** Header names a workspace-scoped request and a state-changing request must carry. */
export const WORKSPACE_HEADER = 'x-workspace-id';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'nexus';

/* -------------------------------- Expenses -------------------------------- */

/** Fixed expense categories, so Profit & Loss groups costs the same way in every workspace. */
export const EXPENSE_CATEGORIES = [
  'cost_of_goods',
  'shipping',
  'marketing',
  'salaries',
  'rent',
  'software',
  'utilities',
  'fees',
  'taxes',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  cost_of_goods: 'Cost of goods',
  shipping: 'Shipping & delivery',
  marketing: 'Marketing & ads',
  salaries: 'Salaries & wages',
  rent: 'Rent',
  software: 'Software & subscriptions',
  utilities: 'Utilities',
  fees: 'Bank & payment fees',
  taxes: 'Taxes & licences',
  other: 'Other',
};

export const EXPENSE_LIMITS = {
  maxAmountCents: 100_000_000,
  maxDescription: 200,
  maxVendor: 120,
  maxNotes: 500,
  minDate: '2000-01-01',
} as const;

export const EXPENSE_SORT_FIELDS = ['spentOn', 'amount'] as const;
export type ExpenseSortField = (typeof EXPENSE_SORT_FIELDS)[number];

/** Longest Profit & Loss statement, in months. */
export const MAX_PNL_MONTHS = 24;
