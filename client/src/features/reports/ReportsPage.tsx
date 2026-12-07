import {
  CHANNELS,
  CHANNEL_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  type CategoryDto,
  type OrdersReportDto,
  type ReportSortField,
} from '@nexus/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Field';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { errorMessage } from '../../lib/errorMessage';
import { useToast } from '../../components/ui/Toast';
import { api, downloadFile } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatCalendarDate, formatDateTime, formatMoney, formatNumber } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { toApiQuery, useReportFilters, type ReportFilters } from './useReportFilters';

/** Checkbox menu for a multi-value filter. */
function MultiSelectFilter<T extends string>({
  label,
  options,
  labels,
  selected,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  selected: T[];
  onChange: (values: T[]) => void;
}) {
  return (
    <details className="group relative">
      <summary
        className={cn(
          'flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border bg-surface px-3 text-sm shadow-sm select-none hover:bg-canvas [&::-webkit-details-marker]:hidden',
          selected.length ? 'border-accent/40 text-ink' : 'border-line text-ink-muted',
        )}
      >
        {label}
        {selected.length ? (
          <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{selected.length}</span>
        ) : null}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <fieldset className="absolute left-0 z-20 mt-1 w-52 rounded-lg border border-line bg-surface p-1.5 shadow-pop">
        <legend className="sr-only">{label}</legend>
        {options.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-canvas"
          >
            <input
              type="checkbox"
              className="size-4 rounded border-line accent-[var(--color-accent)]"
              checked={selected.includes(option)}
              onChange={(e) =>
                onChange(e.target.checked ? [...selected, option] : selected.filter((value) => value !== option))
              }
            />
            {labels[option]}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

function Chip({ children, onRemove, label }: { children: ReactNode; onRemove: () => void; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pr-1 pl-2.5 text-xs font-medium text-accent-hover">
      {children}
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full p-0.5 hover:bg-accent/10"
        aria-label={`Remove filter: ${label}`}
      >
        <X className="size-3" aria-hidden />
      </button>
    </span>
  );
}

function SortHeader({
  field,
  label,
  filters,
  onSort,
  align = 'left',
}: {
  field: ReportSortField;
  label: string;
  filters: ReportFilters;
  onSort: (field: ReportSortField) => void;
  align?: 'left' | 'right';
}) {
  const active = filters.sort === field;
  const Icon = !active ? ArrowUpDown : filters.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('px-4 py-2.5 font-medium', align === 'right' && 'text-right')}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn('inline-flex items-center gap-1 rounded hover:text-ink', active ? 'text-ink' : '')}
      >
        {label}
        <Icon className="size-3.5" aria-hidden />
      </button>
    </th>
  );
}

export function ReportsPage() {
  const workspace = useWorkspace();
  const { can } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const { filters, update, reset, activeCount, pageSizes } = useReportFilters();
  const [search, setSearch] = useState(filters.q);
  const [exporting, setExporting] = useState(false);

  // Debounce free-text search so typing does not fire a request per keystroke.
  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    if (search === filters.q) return;
    const id = setTimeout(() => update({ q: search.trim() }), 350);
    return () => clearTimeout(id);
  }, [search, filters.q, update]);

  const categories = useQuery({
    queryKey: ['ws', workspace.id, 'categories'],
    queryFn: () => api<CategoryDto[]>('/reports/categories'),
    staleTime: 5 * 60_000,
  });

  const report = useQuery({
    queryKey: ['ws', workspace.id, 'reports', 'orders', filters],
    queryFn: ({ signal }) =>
      api<OrdersReportDto>('/reports/orders', {
        query: { ...toApiQuery(filters), page: filters.page, pageSize: filters.pageSize },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  function onSort(field: ReportSortField) {
    if (filters.sort === field) update({ dir: filters.dir === 'asc' ? 'desc' : 'asc' });
    else update({ sort: field, dir: field === 'status' ? 'asc' : 'desc' });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const name = await downloadFile('/exports/orders.csv', toApiQuery(filters), 'orders.csv');
      toast.success(`Exported ${name}`);
    } catch (err) {
      toast.error(`Export failed: ${errorMessage(err)}`);
    } finally {
      setExporting(false);
    }
  }

  const data = report.data;
  const categoryName = categories.data?.find((c) => c.id === filters.categoryId)?.name;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Orders report</h1>
          <p className="mt-1 text-sm text-ink-muted">Search, filter and export every order in this workspace.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('exportData') ? (
            <Button
              variant="secondary"
              onClick={exportCsv}
              loading={exporting}
              disabled={!data || data.total === 0}
              icon={<Download className="size-4" aria-hidden />}
            >
              Export CSV
            </Button>
          ) : null}
          {can('recordSales') ? (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => navigate('/sales/new')}>
              Record sale
            </Button>
          ) : null}
        </div>
      </div>

      <Card className="overflow-visible">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden
            />
            <label htmlFor="report-search" className="sr-only">
              Search orders
            </label>
            <Input
              id="report-search"
              type="search"
              placeholder="Search reference, customer or product"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <MultiSelectFilter
            label="Status"
            options={ORDER_STATUSES}
            labels={ORDER_STATUS_LABELS}
            selected={filters.status}
            onChange={(status) => update({ status })}
          />
          <MultiSelectFilter
            label="Channel"
            options={CHANNELS}
            labels={CHANNEL_LABELS}
            selected={filters.channel}
            onChange={(channel) => update({ channel })}
          />
          <label htmlFor="report-category" className="sr-only">
            Category
          </label>
          <div className="w-full sm:w-44">
            <Select
              id="report-category"
              value={filters.categoryId}
              onChange={(e) => update({ categoryId: e.target.value })}
            >
              <option value="">All categories</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="sr-only" htmlFor="report-from">
              From date
            </label>
            <Input
              id="report-from"
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => update({ from: e.target.value })}
              className="w-38"
            />
            <span className="text-ink-subtle" aria-hidden>
              –
            </span>
            <label className="sr-only" htmlFor="report-to">
              To date
            </label>
            <Input
              id="report-to"
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => update({ to: e.target.value })}
              className="w-38"
            />
          </div>
        </div>

        {activeCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <span className="text-xs text-ink-subtle">Active filters:</span>
            {filters.q ? (
              <Chip label={`search ${filters.q}`} onRemove={() => update({ q: '' })}>
                “{filters.q}”
              </Chip>
            ) : null}
            {filters.status.map((s) => (
              <Chip
                key={s}
                label={ORDER_STATUS_LABELS[s]}
                onRemove={() => update({ status: filters.status.filter((x) => x !== s) })}
              >
                {ORDER_STATUS_LABELS[s]}
              </Chip>
            ))}
            {filters.channel.map((c) => (
              <Chip
                key={c}
                label={CHANNEL_LABELS[c]}
                onRemove={() => update({ channel: filters.channel.filter((x) => x !== c) })}
              >
                {CHANNEL_LABELS[c]}
              </Chip>
            ))}
            {filters.categoryId ? (
              <Chip label="category" onRemove={() => update({ categoryId: '' })}>
                {categoryName ?? 'Category'}
              </Chip>
            ) : null}
            {filters.from || filters.to ? (
              <Chip label="date range" onRemove={() => update({ from: '', to: '' })}>
                {filters.from ? formatCalendarDate(filters.from) : 'Any'} –{' '}
                {filters.to ? formatCalendarDate(filters.to) : 'Any'}
              </Chip>
            ) : null}
            <button type="button" onClick={reset} className="ml-auto text-xs font-medium text-accent hover:underline">
              Reset filters
            </button>
          </div>
        ) : null}

        <div className="flex items-center justify-between px-4 py-2.5 text-xs text-ink-muted" aria-live="polite">
          {data ? (
            <span>
              <strong className="font-semibold text-ink">{formatNumber(data.total)}</strong>{' '}
              {data.total === 1 ? 'order' : 'orders'}
              {data.total > 0 ? (
                <>
                  {' '}
                  · total value{' '}
                  <strong className="font-semibold text-ink">{formatMoney(data.filteredTotal, data.currency)}</strong>
                </>
              ) : null}
            </span>
          ) : (
            <Skeleton className="h-4 w-40" />
          )}
          {report.isFetching && data ? <span>Updating…</span> : null}
        </div>

        {report.isError ? (
          <ErrorState error={report.error} onRetry={() => void report.refetch()} />
        ) : !data ? (
          <div className="space-y-2 px-4 pb-4" aria-hidden>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            title="No orders match these filters"
            description="Try removing a filter or widening the date range."
            action={
              activeCount > 0 ? (
                <Button variant="secondary" size="sm" onClick={reset}>
                  Reset filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className={cn('overflow-x-auto', report.isFetching && 'opacity-70 transition-opacity')}>
              <table className="w-full min-w-[820px] text-left text-sm">
                <caption className="sr-only">
                  Orders, sorted by {filters.sort} {filters.dir === 'asc' ? 'ascending' : 'descending'}
                </caption>
                <thead className="border-y border-line bg-canvas/60 text-xs text-ink-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Order
                    </th>
                    <SortHeader field="orderDate" label="Date" filters={filters} onSort={onSort} />
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Customer
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Channel
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Categories
                    </th>
                    <SortHeader field="status" label="Status" filters={filters} onSort={onSort} />
                    <SortHeader field="total" label="Amount" filters={filters} onSort={onSort} align="right" />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((o) => (
                    <tr key={o.id} className="border-b border-line last:border-0 hover:bg-canvas/50">
                      <td className="px-4 py-2.5 font-medium whitespace-nowrap text-ink">
                        <Link to={`/sales/${o.id}`} className="hover:text-accent hover:underline">
                          {o.reference}
                        </Link>
                        {o.source === 'manual' ? (
                          <span className="ml-1.5 rounded bg-canvas px-1 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line ring-inset">
                            Manual
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-ink-muted">
                        {formatDateTime(o.orderDate, workspace.timezone)}
                      </td>
                      <td className="max-w-[14rem] px-4 py-2.5">
                        <p className="truncate text-ink">{o.customer.name}</p>
                        {o.customer.email ? (
                          <p className="truncate text-xs text-ink-subtle">{o.customer.email}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-ink-muted">{CHANNEL_LABELS[o.channel]}</td>
                      <td className="max-w-[12rem] truncate px-4 py-2.5 text-ink-muted">{o.categories.join(', ')}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium whitespace-nowrap text-ink tabular">
                        {formatMoney(o.total, o.currency)}
                        <p className="text-xs font-normal text-ink-subtle">
                          {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav
              aria-label="Pagination"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-ink-muted"
            >
              <div className="flex items-center gap-2">
                <label htmlFor="page-size">Rows per page</label>
                <Select
                  id="page-size"
                  value={filters.pageSize}
                  onChange={(e) => update({ pageSize: Number(e.target.value) })}
                  className="h-8 w-20 text-xs"
                >
                  {pageSizes.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex items-center gap-3">
                <span>
                  Page {data.page} of {data.totalPages}
                </span>
                <div className="flex gap-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => update({ page: data.page - 1 })}
                    disabled={data.page <= 1}
                    aria-label="Previous page"
                    icon={<ChevronLeft className="size-4" aria-hidden />}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => update({ page: data.page + 1 })}
                    disabled={data.page >= data.totalPages}
                    aria-label="Next page"
                    icon={<ChevronRight className="size-4" aria-hidden />}
                  />
                </div>
              </div>
            </nav>
          </>
        )}
      </Card>
    </div>
  );
}
