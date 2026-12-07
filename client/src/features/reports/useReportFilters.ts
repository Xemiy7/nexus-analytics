import {
  CHANNELS,
  ORDER_STATUSES,
  REPORT_SORT_FIELDS,
  type Channel,
  type OrderStatus,
  type ReportSortField,
} from '@nexus/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

export interface ReportFilters {
  q: string;
  status: OrderStatus[];
  channel: Channel[];
  categoryId: string;
  from: string;
  to: string;
  sort: ReportSortField;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export const DEFAULT_FILTERS: ReportFilters = {
  q: '',
  status: [],
  channel: [],
  categoryId: '',
  from: '',
  to: '',
  sort: 'orderDate',
  dir: 'desc',
  page: 1,
  pageSize: 25,
};

const PAGE_SIZES = [10, 25, 50, 100];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function list<T extends string>(raw: string | null, allowed: readonly T[]): T[] {
  if (!raw) return [];
  return raw.split(',').filter((v): v is T => (allowed as readonly string[]).includes(v));
}

/** Report filters are encoded in the query string, so any filtered view is shareable. */
export function useReportFilters() {
  const [search, setSearch] = useSearchParams();

  const filters = useMemo<ReportFilters>(() => {
    const sort = search.get('sort');
    const pageSize = Number(search.get('pageSize'));
    const from = search.get('from') ?? '';
    const to = search.get('to') ?? '';
    return {
      q: (search.get('q') ?? '').slice(0, 100),
      status: list(search.get('status'), ORDER_STATUSES),
      channel: list(search.get('channel'), CHANNELS),
      categoryId: search.get('categoryId') ?? '',
      from: DATE.test(from) ? from : '',
      to: DATE.test(to) ? to : '',
      sort: REPORT_SORT_FIELDS.includes(sort as ReportSortField) ? (sort as ReportSortField) : 'orderDate',
      dir: search.get('dir') === 'asc' ? 'asc' : 'desc',
      page: Math.max(1, Number.parseInt(search.get('page') ?? '1', 10) || 1),
      pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : 25,
    };
  }, [search]);

  /** Applies a patch; any change other than paging returns to page 1. */
  const update = useCallback(
    (patch: Partial<ReportFilters>) => {
      const next: ReportFilters = { ...filters, ...patch };
      if (!('page' in patch)) next.page = 1;
      const out = new URLSearchParams();
      if (next.q) out.set('q', next.q);
      if (next.status.length) out.set('status', next.status.join(','));
      if (next.channel.length) out.set('channel', next.channel.join(','));
      if (next.categoryId) out.set('categoryId', next.categoryId);
      if (next.from) out.set('from', next.from);
      if (next.to) out.set('to', next.to);
      if (next.sort !== 'orderDate') out.set('sort', next.sort);
      if (next.dir !== 'desc') out.set('dir', next.dir);
      if (next.page > 1) out.set('page', String(next.page));
      if (next.pageSize !== 25) out.set('pageSize', String(next.pageSize));
      setSearch(out, { replace: true });
    },
    [filters, setSearch],
  );

  const reset = useCallback(() => setSearch(new URLSearchParams(), { replace: true }), [setSearch]);

  const activeCount =
    (filters.q ? 1 : 0) +
    filters.status.length +
    filters.channel.length +
    (filters.categoryId ? 1 : 0) +
    (filters.from || filters.to ? 1 : 0);

  return { filters, update, reset, activeCount, pageSizes: PAGE_SIZES };
}

/** The API query for the current filters (dates/ids omitted when empty). */
export function toApiQuery(f: ReportFilters) {
  return {
    q: f.q || undefined,
    status: f.status,
    channel: f.channel,
    categoryId: f.categoryId || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    sort: f.sort,
    dir: f.dir,
  };
}
