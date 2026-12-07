import { GRANULARITIES, type Granularity, type RevenueTrendDto, type TrendPoint } from '@nexus/shared';
import { BarChart3, Table2 } from 'lucide-react';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Area,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardHeader } from '../../components/ui/Card';
import { Select } from '../../components/ui/Field';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { formatMoney, formatNumber } from '../../lib/format';

/* Chart tokens: validated categorical slot 1 for the primary series, neutral for the comparison. */
const SERIES = '#257de0';
const COMPARE = '#98a2b3';
const GRID = '#eaecf0';
const AXIS_TEXT = '#667085';

const GRANULARITY_LABELS: Record<Granularity, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly' };

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ payload: TrendPoint }>;
}

function TrendTooltip({
  active,
  payload,
  currency,
  metric,
}: TooltipProps & { currency: string; metric: 'revenue' | 'orders' }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const current = metric === 'revenue' ? formatMoney(point.revenue, currency) : formatNumber(point.orders);
  const previous =
    metric === 'revenue'
      ? point.previousRevenue !== undefined
        ? formatMoney(point.previousRevenue, currency)
        : null
      : point.previousOrders !== undefined
        ? formatNumber(point.previousOrders)
        : null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-pop">
      <p className="mb-1 font-medium text-ink">{point.label}</p>
      <p className="flex items-center gap-2 text-ink">
        <span className="h-0.5 w-3 rounded-full" style={{ background: SERIES }} aria-hidden />
        {metric === 'revenue' ? 'Revenue' : 'Orders'}: <span className="font-semibold tabular">{current}</span>
      </p>
      {previous !== null ? (
        <p className="mt-0.5 flex items-center gap-2 text-ink-muted">
          <span
            className="h-0.5 w-3 rounded-full border-t-2 border-dashed"
            style={{ borderColor: COMPARE }}
            aria-hidden
          />
          Previous period: <span className="tabular">{previous}</span>
        </p>
      ) : null}
      {metric === 'revenue' ? <p className="mt-0.5 text-ink-subtle">{formatNumber(point.orders)} orders</p> : null}
    </div>
  );
}

function LegendItem({ label, dashed }: { label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <span
        aria-hidden
        className="w-4 border-t-2"
        style={{ borderColor: dashed ? COMPARE : SERIES, borderStyle: dashed ? 'dashed' : 'solid' }}
      />
      {label}
    </span>
  );
}

function TrendTable({ data, currency }: { data: RevenueTrendDto; currency: string }) {
  const comparing = data.points.some((p) => p.previousRevenue !== undefined);
  return (
    <div className="max-h-72 overflow-auto px-5 pb-4">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Revenue and orders by period</caption>
        <thead className="sticky top-0 bg-surface text-ink-muted">
          <tr>
            <th className="py-2 font-medium">Period</th>
            <th className="py-2 text-right font-medium">Revenue</th>
            <th className="py-2 text-right font-medium">Orders</th>
            {comparing ? <th className="py-2 text-right font-medium">Prev. revenue</th> : null}
          </tr>
        </thead>
        <tbody className="tabular">
          {data.points.map((p) => (
            <tr key={p.bucket} className="border-t border-line">
              <td className="py-1.5 text-ink">{p.label}</td>
              <td className="py-1.5 text-right text-ink">{formatMoney(p.revenue, currency)}</td>
              <td className="py-1.5 text-right text-ink">{formatNumber(p.orders)}</td>
              {comparing ? (
                <td className="py-1.5 text-right text-ink-muted">{formatMoney(p.previousRevenue ?? '0', currency)}</td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface TrendCardProps {
  query: { data?: RevenueTrendDto; isPending: boolean; isError: boolean; error: unknown; refetch: () => void };
  currency: string;
}

function ViewToggle({ table, onToggle }: { table: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-muted hover:bg-canvas hover:text-ink"
      aria-pressed={table}
    >
      {table ? <BarChart3 className="size-3.5" aria-hidden /> : <Table2 className="size-3.5" aria-hidden />}
      {table ? 'Chart' : 'Table'}
    </button>
  );
}

const hasData = (data?: RevenueTrendDto) =>
  Boolean(data?.points.some((p) => p.orders > 0 || Number(p.previousRevenue ?? 0) > 0));

export function RevenueTrendCard({
  query,
  currency,
  granularity,
  onGranularity,
}: TrendCardProps & { granularity: Granularity; onGranularity: (g: Granularity) => void }) {
  const [table, setTable] = useState(false);
  const comparing = Boolean(query.data?.points.some((p) => p.previousRevenue !== undefined));

  return (
    <Card aria-labelledby="revenue-trend-title" className="lg:col-span-2">
      <CardHeader
        id="revenue-trend-title"
        title="Revenue trend"
        description="Paid, processing and completed orders"
        actions={
          <>
            <label htmlFor="granularity" className="sr-only">
              Granularity
            </label>
            <Select
              id="granularity"
              value={granularity}
              onChange={(e) => onGranularity(e.target.value as Granularity)}
              className="h-8 w-28 text-xs"
            >
              {GRANULARITIES.map((g) => (
                <option key={g} value={g}>
                  {GRANULARITY_LABELS[g]}
                </option>
              ))}
            </Select>
            <ViewToggle table={table} onToggle={() => setTable((v) => !v)} />
          </>
        }
      />
      {query.isPending ? (
        <div className="px-5 pb-5">
          <Skeleton className="h-64 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : !hasData(query.data) ? (
        <EmptyState
          title="No revenue in this period"
          description="Try a longer date range, or import orders to see trends."
        />
      ) : table ? (
        <TrendTable data={query.data!} currency={currency} />
      ) : (
        <div className="px-2 pb-4">
          {comparing ? (
            <div className="flex gap-4 px-3 pb-2">
              <LegendItem label="This period" />
              <LegendItem label="Previous period" dashed />
            </div>
          ) : null}
          <div className="h-64" role="img" aria-label="Revenue over time. Use the Table view for exact values.">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={query.data!.points} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={SERIES} stopOpacity={0.16} />
                    <stop offset="100%" stopColor={SERIES} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: GRID }}
                  tick={{ fill: AXIS_TEXT, fontSize: 11 }}
                  minTickGap={24}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: AXIS_TEXT, fontSize: 11 }}
                  tickFormatter={(v: number) => formatMoney(v, currency, { compact: true })}
                  width={64}
                />
                <Tooltip
                  cursor={{ stroke: '#c2c2c2', strokeWidth: 1 }}
                  content={(props) => (
                    <TrendTooltip {...(props as unknown as TooltipProps)} currency={currency} metric="revenue" />
                  )}
                />
                {comparing ? (
                  <Line
                    type="monotone"
                    dataKey={(p: TrendPoint) => Number(p.previousRevenue ?? 0)}
                    name="Previous period"
                    stroke={COMPARE}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff' }}
                    isAnimationActive={false}
                  />
                ) : null}
                <Area
                  type="monotone"
                  dataKey={(p: TrendPoint) => Number(p.revenue)}
                  name="Revenue"
                  stroke={SERIES}
                  strokeWidth={2}
                  fill="url(#revenueFill)"
                  activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff' }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Card>
  );
}

export function OrdersTrendCard({ query }: TrendCardProps) {
  return (
    <Card aria-labelledby="orders-trend-title">
      <CardHeader id="orders-trend-title" title="Orders" description="Qualifying orders per period" />
      {query.isPending ? (
        <div className="px-5 pb-5">
          <Skeleton className="h-56 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : !hasData(query.data) ? (
        <EmptyState title="No orders in this period" />
      ) : (
        <div className="h-56 px-2 pb-4" role="img" aria-label="Orders per period">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={query.data!.points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: GRID }}
                tick={{ fill: AXIS_TEXT, fontSize: 11 }}
                minTickGap={24}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fill: AXIS_TEXT, fontSize: 11 }}
                allowDecimals={false}
                width={36}
              />
              <Tooltip
                cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                content={(props) => (
                  <TrendTooltip {...(props as unknown as TooltipProps)} currency="USD" metric="orders" />
                )}
              />
              <Bar
                dataKey="orders"
                name="Orders"
                fill={SERIES}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
