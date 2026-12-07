import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  type ExpenseCategory,
  type ExpenseSortField,
} from '@nexus/shared';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Field';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';
import { downloadFile } from '../../lib/api';
import { cn } from '../../lib/cn';
import { errorMessage } from '../../lib/errorMessage';
import { formatCalendarDate, formatMoney, formatNumber } from '../../lib/format';
import { useSession } from '../auth/session';
import { useExpenses } from './useAccounting';

const PAGE_SIZE = 25;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

interface ExpenseFilters {
  q: string;
  category: ExpenseCategory | '';
  from: string;
  to: string;
  sort: ExpenseSortField;
  dir: 'asc' | 'desc';
  page: number;
}

/** Ledger filters live in the URL, so a filtered view can be bookmarked or shared. */
function useExpenseFilters() {
  const [search, setSearch] = useSearchParams();
  const filters = useMemo<ExpenseFilters>(() => {
    const category = search.get('category') ?? '';
    const from = search.get('from') ?? '';
    const to = search.get('to') ?? '';
    return {
      q: (search.get('q') ?? '').slice(0, 100),
      category: (EXPENSE_CATEGORIES as readonly string[]).includes(category) ? (category as ExpenseCategory) : '',
      from: DATE.test(from) ? from : '',
      to: DATE.test(to) ? to : '',
      sort: search.get('sort') === 'amount' ? 'amount' : 'spentOn',
      dir: search.get('dir') === 'asc' ? 'asc' : 'desc',
      page: Math.max(1, Number.parseInt(search.get('page') ?? '1', 10) || 1),
    };
  }, [search]);

  const update = useCallback(
    (patch: Partial<ExpenseFilters>) => {
      const next = { ...filters, ...patch };
      if (!('page' in patch)) next.page = 1;
      const out = new URLSearchParams();
      if (next.q) out.set('q', next.q);
      if (next.category) out.set('category', next.category);
      if (next.from) out.set('from', next.from);
      if (next.to) out.set('to', next.to);
      if (next.sort !== 'spentOn') out.set('sort', next.sort);
      if (next.dir !== 'desc') out.set('dir', next.dir);
      if (next.page > 1) out.set('page', String(next.page));
      setSearch(out, { replace: true });
    },
    [filters, setSearch],
  );
  const reset = useCallback(() => setSearch(new URLSearchParams(), { replace: true }), [setSearch]);
  const active = Boolean(filters.q || filters.category || filters.from || filters.to);
  return { filters, update, reset, active };
}

function apiQuery(f: ExpenseFilters) {
  return {
    q: f.q || undefined,
    category: f.category || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    sort: f.sort,
    dir: f.dir,
  };
}

function SortButton({
  field,
  label,
  filters,
  onSort,
}: {
  field: ExpenseSortField;
  label: string;
  filters: ExpenseFilters;
  onSort: (f: ExpenseSortField) => void;
}) {
  const active = filters.sort === field;
  const Icon = !active ? ArrowUpDown : filters.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={cn('inline-flex items-center gap-1 rounded hover:text-ink', active && 'text-ink')}
    >
      {label}
      <Icon className="size-3.5" aria-hidden />
    </button>
  );
}

export function ExpensesPage() {
  const { can } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const { filters, update, reset, active } = useExpenseFilters();
  const [search, setSearch] = useState(filters.q);
  const [exporting, setExporting] = useState(false);

  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    if (search === filters.q) return;
    const id = setTimeout(() => update({ q: search.trim() }), 350);
    return () => clearTimeout(id);
  }, [search, filters.q, update]);

  const ledger = useExpenses({ ...apiQuery(filters), page: filters.page, pageSize: PAGE_SIZE });
  const data = ledger.data;

  function onSort(field: ExpenseSortField) {
    if (filters.sort === field) update({ dir: filters.dir === 'asc' ? 'desc' : 'asc' });
    else update({ sort: field, dir: 'desc' });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const name = await downloadFile('/expenses/export.csv', apiQuery(filters), 'expenses.csv');
      toast.success(`Exported ${name}`);
    } catch (err) {
      toast.error(`Export failed: ${errorMessage(err)}`);
    } finally {
      setExporting(false);
    }
  }

  const sortLabel = filters.sort === 'amount' ? 'amount' : 'date';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Expenses</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Everything the business spends. Expenses are subtracted from revenue in{' '}
            <Link to="/profit-loss" className="font-medium text-accent hover:underline">
              Profit &amp; Loss
            </Link>
            .
          </p>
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
          {can('recordExpenses') ? (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => navigate('/expenses/new')}>
              Add expense
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
              aria-hidden
            />
            <label htmlFor="expense-search" className="sr-only">
              Search expenses
            </label>
            <Input
              id="expense-search"
              type="search"
              placeholder="Search description or vendor"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <label htmlFor="expense-category" className="sr-only">
            Category
          </label>
          <div className="w-full sm:w-52">
            <Select
              id="expense-category"
              value={filters.category}
              onChange={(e) => update({ category: e.target.value as ExpenseCategory | '' })}
            >
              <option value="">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {EXPENSE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="sr-only" htmlFor="expense-from">
              From date
            </label>
            <Input
              id="expense-from"
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => update({ from: e.target.value })}
              className="w-38"
            />
            <span className="text-ink-subtle" aria-hidden>
              –
            </span>
            <label className="sr-only" htmlFor="expense-to">
              To date
            </label>
            <Input
              id="expense-to"
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => update({ to: e.target.value })}
              className="w-38"
            />
          </div>
          {active ? (
            <Button variant="ghost" size="sm" onClick={reset}>
              Reset filters
            </Button>
          ) : null}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 text-xs text-ink-muted" aria-live="polite">
          {data ? (
            <span>
              <strong className="font-semibold text-ink">{formatNumber(data.total)}</strong>{' '}
              {data.total === 1 ? 'expense' : 'expenses'}
              {data.total > 0 ? (
                <>
                  {' '}
                  · total{' '}
                  <strong className="font-semibold text-ink" data-testid="expenses-total">
                    {formatMoney(data.filteredTotal, data.currency)}
                  </strong>
                </>
              ) : null}
            </span>
          ) : (
            <Skeleton className="h-4 w-40" />
          )}
          {ledger.isFetching && data ? <span>Updating…</span> : null}
        </div>

        {ledger.isError ? (
          <ErrorState error={ledger.error} onRetry={() => void ledger.refetch()} />
        ) : !data ? (
          <div className="space-y-2 px-4 pb-4" aria-hidden>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          active ? (
            <EmptyState
              title="No expenses match these filters"
              description="Try removing a filter or widening the date range."
              action={
                <Button variant="secondary" size="sm" onClick={reset}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No expenses yet"
              description="Record rent, stock purchases, ads and other costs to see your real profit."
              action={
                can('recordExpenses') ? (
                  <Button size="sm" onClick={() => navigate('/expenses/new')}>
                    Add your first expense
                  </Button>
                ) : undefined
              }
            />
          )
        ) : (
          <>
            <div className={cn('overflow-x-auto', ledger.isFetching && 'opacity-70 transition-opacity')}>
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">
                  Expenses, sorted by {sortLabel} {filters.dir === 'asc' ? 'ascending' : 'descending'}
                </caption>
                <thead className="border-y border-line bg-canvas/60 text-xs text-ink-muted">
                  <tr>
                    <th
                      scope="col"
                      className="px-4 py-2.5 font-medium"
                      aria-sort={
                        filters.sort === 'spentOn' ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                      }
                    >
                      <SortButton field="spentOn" label="Date" filters={filters} onSort={onSort} />
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Description
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Category
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Recorded by
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-right font-medium"
                      aria-sort={
                        filters.sort === 'amount' ? (filters.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                      }
                    >
                      <SortButton field="amount" label="Amount" filters={filters} onSort={onSort} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((e) => (
                    <tr key={e.id} className="border-b border-line last:border-0 hover:bg-canvas/50">
                      <td className="px-4 py-2.5 whitespace-nowrap text-ink-muted">{formatCalendarDate(e.spentOn)}</td>
                      <td className="max-w-[20rem] px-4 py-2.5">
                        <Link
                          to={`/expenses/${e.id}`}
                          className="block truncate font-medium text-ink hover:text-accent hover:underline"
                        >
                          {e.description}
                        </Link>
                        {e.vendor ? <p className="truncate text-xs text-ink-subtle">{e.vendor}</p> : null}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge>{EXPENSE_CATEGORY_LABELS[e.category]}</Badge>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-ink-muted">{e.createdBy?.name ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right font-medium whitespace-nowrap text-ink tabular">
                        {formatMoney(e.amount, e.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav
              aria-label="Pagination"
              className="flex items-center justify-end gap-3 border-t border-line px-4 py-3 text-xs text-ink-muted"
            >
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
            </nav>
          </>
        )}
      </Card>
    </div>
  );
}
