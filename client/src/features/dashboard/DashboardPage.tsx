import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/States';
import { formatMoney, formatNumber, formatPercent, formatRange, formatRelativeTime } from '../../lib/format';
import { useWorkspace } from '../auth/session';
import { BreakdownCard, RecentOrdersCard, TopProductsCard } from './BreakdownCards';
import { DateRangeControl } from './DateRangeControl';
import { MetricCard, MetricCardSkeleton } from './MetricCard';
import { OrdersTrendCard, RevenueTrendCard } from './TrendCharts';
import {
  dashboardKey,
  useBreakdowns,
  useDashboardParams,
  useRecentOrders,
  useRevenueTrend,
  useSummary,
} from './useDashboard';

/** Re-renders periodically so "Updated 3 min ago" stays truthful. */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function DashboardPage() {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const [params, update] = useDashboardParams();
  const summary = useSummary(params);
  const trend = useRevenueTrend(params);
  const breakdowns = useBreakdowns(params);
  const range = summary.data?.range;
  const recent = useRecentOrders(range ? { from: range.from, to: range.to } : undefined);
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);

  const currency = summary.data?.currency ?? workspace.currency;
  const money = (v: string | number) => formatMoney(v, currency);
  const isFetching = summary.isFetching || trend.isFetching || breakdowns.isFetching;

  async function refresh() {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: dashboardKey(workspace.id) });
    } finally {
      setRefreshing(false);
    }
  }

  const m = summary.data?.metrics;
  const reportHref = range ? `/reports?from=${range.from}&to=${range.to}` : '/reports';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Overview</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {range ? (
              <>
                {formatRange(range.from, range.to)}
                {summary.data?.comparisonRange ? (
                  <span className="text-ink-subtle">
                    {' '}
                    · compared with {formatRange(summary.data.comparisonRange.from, summary.data.comparisonRange.to)}
                  </span>
                ) : null}
              </>
            ) : (
              'Loading range…'
            )}
          </p>
          <div className="mt-2 flex items-center gap-2 text-xs text-ink-subtle">
            <span aria-live="polite">
              {summary.data ? `Updated ${formatRelativeTime(summary.data.generatedAt, now)}` : null}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={refresh}
              disabled={refreshing || isFetching}
              icon={
                <RefreshCw className={refreshing || isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} aria-hidden />
              }
            >
              Refresh
            </Button>
          </div>
        </div>
        <DateRangeControl
          key={`${params.preset}-${params.from}-${params.to}`}
          params={params}
          onChange={update}
          resolved={range}
        />
      </div>

      {summary.isError ? (
        <div className="rounded-card border border-line bg-surface">
          <ErrorState error={summary.error} onRetry={() => void summary.refetch()} title="Could not load metrics" />
        </div>
      ) : (
        <section
          aria-label="Key metrics"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        >
          {!m ? (
            Array.from({ length: 5 }, (_, i) => <MetricCardSkeleton key={i} />)
          ) : (
            <>
              <MetricCard
                label="Total revenue"
                value={money(m.totalRevenue.value)}
                comparison={m.totalRevenue.comparison}
                comparing={params.compare}
                formatPrevious={(p) => money(p)}
              />
              <MetricCard
                label="Total orders"
                value={formatNumber(m.totalOrders.value)}
                comparison={m.totalOrders.comparison}
                comparing={params.compare}
                formatPrevious={(p) => formatNumber(Number(p))}
              />
              <MetricCard
                label="Active customers"
                value={formatNumber(m.activeCustomers.value)}
                comparison={m.activeCustomers.comparison}
                comparing={params.compare}
                formatPrevious={(p) => formatNumber(Number(p))}
              />
              <MetricCard
                label="Average order value"
                value={money(m.averageOrderValue.value)}
                comparison={m.averageOrderValue.comparison}
                comparing={params.compare}
                formatPrevious={(p) => money(p)}
              />
              <MetricCard
                label="Conversion rate"
                value={m.conversionRate.value === null ? '—' : formatPercent(m.conversionRate.value, 2)}
                comparison={m.conversionRate.comparison}
                comparing={params.compare && m.conversionRate.value !== null}
                formatPrevious={(p) => formatPercent(Number(p), 2)}
                footnote={
                  m.conversionRate.value === null
                    ? 'No storefront session data for this range'
                    : !params.compare
                      ? `${formatNumber(m.conversionRate.storefrontOrders)} orders / ${formatNumber(m.conversionRate.sessions)} sessions`
                      : undefined
                }
              />
            </>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <RevenueTrendCard
          query={trend}
          currency={currency}
          granularity={params.granularity}
          onGranularity={(granularity) => update({ granularity })}
        />
        <BreakdownCard
          title="Revenue by channel"
          description="Share of qualifying revenue"
          query={breakdowns}
          pick={(d) => d.byChannel}
          currency={currency}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <OrdersTrendCard query={trend} currency={currency} />
        <BreakdownCard
          title="Revenue by category"
          description="Order lines grouped by product category"
          query={breakdowns}
          pick={(d) => d.byCategory}
          currency={currency}
        />
        <TopProductsCard query={breakdowns} currency={currency} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <RecentOrdersCard query={recent} timezone={workspace.timezone} reportHref={reportHref} />
        <section className="rounded-card border border-line bg-surface p-5 text-xs text-ink-muted shadow-card">
          <h2 className="text-sm font-semibold text-ink">How these numbers are calculated</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-4">
            <li>Revenue, orders, customers and AOV count only paid, processing and completed orders.</li>
            <li>Pending, cancelled and refunded orders are excluded everywhere, so cards and charts always agree.</li>
            <li>Conversion rate = storefront orders (online store + mobile app) ÷ storefront sessions.</li>
            <li>Dates are calendar days in {workspace.timezone.replace(/_/g, ' ')}.</li>
            {summary.data ? (
              <li>
                This range: {formatNumber(Object.values(summary.data.statusCounts).reduce((a, b) => a + b, 0))} orders
                in total, of which {formatNumber(summary.data.statusCounts.pending)} pending,{' '}
                {formatNumber(summary.data.statusCounts.cancelled)} cancelled and{' '}
                {formatNumber(summary.data.statusCounts.refunded)} refunded.
              </li>
            ) : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
