import {
  DATE_PRESETS,
  GRANULARITIES,
  type BreakdownsDto,
  type DashboardSummaryDto,
  type DatePreset,
  type Granularity,
  type OrdersReportDto,
  type RevenueTrendDto,
} from '@nexus/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { useWorkspace } from '../auth/session';

export interface DashboardParams {
  preset: DatePreset;
  from?: string;
  to?: string;
  compare: boolean;
  granularity: Granularity;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Dashboard filters live in the URL so a view can be bookmarked or shared. */
export function useDashboardParams() {
  const [search, setSearch] = useSearchParams();

  const params = useMemo<DashboardParams>(() => {
    const presetParam = search.get('preset');
    let preset: DatePreset = DATE_PRESETS.includes(presetParam as DatePreset)
      ? (presetParam as DatePreset)
      : 'last_30_days';
    const from = search.get('from') ?? undefined;
    const to = search.get('to') ?? undefined;
    if (preset === 'custom' && !(from && to && DATE.test(from) && DATE.test(to) && from <= to)) preset = 'last_30_days';
    const g = search.get('granularity');
    return {
      preset,
      ...(preset === 'custom' ? { from, to } : {}),
      compare: search.get('compare') !== 'false',
      granularity: GRANULARITIES.includes(g as Granularity) ? (g as Granularity) : 'day',
    };
  }, [search]);

  const update = useCallback(
    (patch: Partial<DashboardParams>) => {
      const next = { ...params, ...patch };
      const out = new URLSearchParams();
      if (next.preset !== 'last_30_days') out.set('preset', next.preset);
      if (next.preset === 'custom' && next.from && next.to) {
        out.set('from', next.from);
        out.set('to', next.to);
      }
      if (!next.compare) out.set('compare', 'false');
      if (next.granularity !== 'day') out.set('granularity', next.granularity);
      setSearch(out, { replace: true });
    },
    [params, setSearch],
  );

  return [params, update] as const;
}

function rangeQuery(p: DashboardParams) {
  return { preset: p.preset, from: p.from, to: p.to };
}

export function dashboardKey(workspaceId: string) {
  return ['ws', workspaceId, 'dashboard'] as const;
}

export function useSummary(p: DashboardParams) {
  const ws = useWorkspace();
  return useQuery({
    queryKey: [...dashboardKey(ws.id), 'summary', rangeQuery(p), p.compare],
    queryFn: ({ signal }) =>
      api<DashboardSummaryDto>('/dashboard/summary', { query: { ...rangeQuery(p), compare: p.compare }, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useRevenueTrend(p: DashboardParams) {
  const ws = useWorkspace();
  return useQuery({
    queryKey: [...dashboardKey(ws.id), 'trend', rangeQuery(p), p.granularity, p.compare],
    queryFn: ({ signal }) =>
      api<RevenueTrendDto>('/dashboard/revenue-trend', {
        query: { ...rangeQuery(p), granularity: p.granularity, compare: p.compare },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

export function useBreakdowns(p: DashboardParams) {
  const ws = useWorkspace();
  return useQuery({
    queryKey: [...dashboardKey(ws.id), 'breakdowns', rangeQuery(p)],
    queryFn: ({ signal }) => api<BreakdownsDto>('/dashboard/breakdowns', { query: rangeQuery(p), signal }),
    placeholderData: keepPreviousData,
  });
}

/** Recent orders use the resolved range from the summary so both agree on the dates. */
export function useRecentOrders(range: { from: string; to: string } | undefined) {
  const ws = useWorkspace();
  return useQuery({
    queryKey: [...dashboardKey(ws.id), 'recent', range],
    queryFn: ({ signal }) =>
      api<OrdersReportDto>('/reports/orders', {
        query: { from: range!.from, to: range!.to, sort: 'orderDate', dir: 'desc', pageSize: 6 },
        signal,
      }),
    enabled: Boolean(range),
    placeholderData: keepPreviousData,
  });
}
