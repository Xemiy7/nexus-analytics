import { MAX_PNL_MONTHS, monthsBetweenInclusive, type ProfitLossDto, type ProfitLossMonth } from '@nexus/shared';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHeader } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { cn } from '../../lib/cn';
import { dateInZone, formatMoney, formatPercent } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { useProfitLoss } from './useAccounting';

/* Validated categorical slots 1 and 2 (blue, orange). Orange is under 3:1 on white, so the
 * chart always ships with a legend and the statement table below carries every exact value. */
const INCOME = '#257de0';
const EXPENSES = '#f47230';
const GRID = '#eaecf0';
const AXIS_TEXT = '#667085';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
type PeriodPreset = 'last_12' | 'this_year' | 'last_year' | 'custom';

const PRESET_LABELS: Record<PeriodPreset, string> = {
  last_12: 'Last 12 months',
  this_year: 'This year',
  last_year: 'Last year',
  custom: 'Custom months',
};

/** The selected period lives in the URL (`?period=&from=&to=`), so a statement can be shared. */
function usePeriod(timezone: string) {
  const [search, setSearch] = useSearchParams();
  const thisMonth = dateInZone(timezone).slice(0, 7);
  const year = Number(thisMonth.slice(0, 4));
  const raw = search.get('period');
  const preset: PeriodPreset = raw && raw in PRESET_LABELS ? (raw as PeriodPreset) : 'last_12';
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';

  const period = useMemo((): { from?: string; to?: string } => {
    switch (preset) {
      case 'this_year':
        return { from: `${year}-01`, to: thisMonth };
      case 'last_year':
        return { from: `${year - 1}-01`, to: `${year - 1}-12` };
      case 'custom':
        return { from: MONTH.test(from) ? from : undefined, to: MONTH.test(to) ? to : undefined };
      default:
        return {};
    }
  }, [preset, from, to, year, thisMonth]);

  const customError =
    preset === 'custom' && period.from && period.to
      ? monthsBetweenInclusive(period.from, period.to) < 1
        ? 'The end month must be on or after the start month.'
        : monthsBetweenInclusive(period.from, period.to) > MAX_PNL_MONTHS
          ? `Choose at most ${MAX_PNL_MONTHS} months.`
          : null
      : null;

  const set = (next: { period: PeriodPreset; from?: string; to?: string }) => {
    const out = new URLSearchParams();
    if (next.period !== 'last_12') out.set('period', next.period);
    if (next.period === 'custom') {
      if (next.from) out.set('from', next.from);
      if (next.to) out.set('to', next.to);
    }
    setSearch(out, { replace: true });
  };

  return { preset, from, to, period, customError, thisMonth, set };
}

function signedMoney(value: string, currency: string) {
  const n = Number(value);
  return n < 0 ? `−${formatMoney(Math.abs(n), currency)}` : formatMoney(value, currency);
}

function Tile({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: 'gain' | 'loss';
}) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p
        className={cn(
          'mt-1.5 text-2xl font-semibold tracking-tight tabular',
          tone === 'loss' ? 'text-danger' : tone === 'gain' ? 'text-success' : 'text-ink',
        )}
      >
        {value}
      </p>
      {detail ? <p className="mt-1 text-xs text-ink-subtle">{detail}</p> : null}
    </Card>
  );
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

function ChartTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ payload: ProfitLossMonth }>;
  currency: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-pop">
      <p className="mb-1 font-medium text-ink">{row.label}</p>
      <p className="flex items-center gap-2 text-ink">
        <span className="size-2 rounded-sm" style={{ background: INCOME }} aria-hidden />
        Income <span className="ml-auto pl-3 font-semibold tabular">{formatMoney(row.income, currency)}</span>
      </p>
      <p className="flex items-center gap-2 text-ink">
        <span className="size-2 rounded-sm" style={{ background: EXPENSES }} aria-hidden />
        Expenses <span className="ml-auto pl-3 font-semibold tabular">{formatMoney(row.expenses, currency)}</span>
      </p>
      <p className="mt-1 border-t border-line pt-1 text-ink-muted">
        Net <span className="font-semibold text-ink tabular">{signedMoney(row.net, currency)}</span>
      </p>
    </div>
  );
}

function Statement({ data }: { data: ProfitLossDto }) {
  const money = (v: string) => signedMoney(v, data.currency);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <caption className="sr-only">Income, expenses and net profit by month</caption>
        <thead>
          <tr className="border-y border-line bg-canvas/60 text-left text-xs font-medium text-ink-muted">
            <th scope="col" className="px-5 py-2.5 font-medium">
              Month
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Income
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Expenses
            </th>
            <th scope="col" className="px-5 py-2.5 text-right font-medium">
              Net profit
            </th>
          </tr>
        </thead>
        <tbody className="tabular">
          {[...data.months].reverse().map((m) => {
            const loss = Number(m.net) < 0;
            return (
              <tr key={m.month} className="border-b border-line">
                <th scope="row" className="px-5 py-2 text-left font-normal text-ink">
                  {m.label}
                </th>
                <td className="px-4 py-2 text-right text-ink">{money(m.income)}</td>
                <td className="px-4 py-2 text-right text-ink">{money(m.expenses)}</td>
                <td className={cn('px-5 py-2 text-right font-medium', loss ? 'text-danger' : 'text-ink')}>
                  {money(m.net)}
                  {loss ? <span className="sr-only"> (loss)</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="tabular">
          <tr className="bg-canvas/60">
            <th scope="row" className="px-5 py-2.5 text-left font-semibold text-ink">
              Total
            </th>
            <td className="px-4 py-2.5 text-right font-semibold text-ink">{money(data.totals.income)}</td>
            <td className="px-4 py-2.5 text-right font-semibold text-ink">{money(data.totals.expenses)}</td>
            <td
              className={cn(
                'px-5 py-2.5 text-right font-semibold',
                Number(data.totals.net) < 0 ? 'text-danger' : 'text-ink',
              )}
              data-testid="pnl-net-total"
            >
              {money(data.totals.net)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function CategoryBreakdown({ data }: { data: ProfitLossDto }) {
  if (data.expensesByCategory.length === 0) {
    return <EmptyState title="No expenses in this period" description="Record expenses to see where money goes." />;
  }
  return (
    <ul className="space-y-3 px-5 pb-5">
      {data.expensesByCategory.map((c) => (
        <li key={c.category}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <Link
              to={`/expenses?category=${c.category}&from=${data.from}-01`}
              className="truncate text-ink hover:text-accent hover:underline"
            >
              {c.label}
            </Link>
            <span className="shrink-0 text-ink tabular">
              {formatMoney(c.amount, data.currency)}{' '}
              <span className="text-xs text-ink-subtle">
                {c.share > 0 && c.share < 0.005 ? '<1%' : formatPercent(c.share, 0)}
              </span>
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-canvas" aria-hidden>
            <div
              className="h-1.5 rounded-full"
              style={{ width: `${Math.max(1, c.share * 100)}%`, background: EXPENSES }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ProfitLossPage() {
  const workspace = useWorkspace();
  const { can } = useSession();
  const { preset, from, to, period, customError, thisMonth, set } = usePeriod(workspace.timezone);
  const pnl = useProfitLoss(customError ? {} : period);
  const data = pnl.data;
  const currency = data?.currency ?? workspace.currency;
  const net = Number(data?.totals.net ?? 0);
  const empty = data && data.totals.sales === 0 && Number(data.totals.expenses) === 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Profit &amp; Loss</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Income from paid, processing and completed sales, minus recorded expenses. Months follow{' '}
            {workspace.timezone}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="pnl-period" className="sr-only">
            Period
          </label>
          <Select
            id="pnl-period"
            value={preset}
            onChange={(e) => {
              const next = e.target.value as PeriodPreset;
              set(next === 'custom' ? { period: next, from: data?.from, to: data?.to } : { period: next });
            }}
            className="w-44"
          >
            {(Object.keys(PRESET_LABELS) as PeriodPreset[]).map((p) => (
              <option key={p} value={p}>
                {PRESET_LABELS[p]}
              </option>
            ))}
          </Select>
          {preset === 'custom' ? (
            <>
              <label htmlFor="pnl-from" className="sr-only">
                From month
              </label>
              <Input
                id="pnl-from"
                type="month"
                value={from}
                max={to || thisMonth}
                min="2000-01"
                onChange={(e) => set({ period: 'custom', from: e.target.value, to })}
                className="w-40"
              />
              <span className="text-ink-subtle" aria-hidden>
                –
              </span>
              <label htmlFor="pnl-to" className="sr-only">
                To month
              </label>
              <Input
                id="pnl-to"
                type="month"
                value={to}
                min={from || undefined}
                onChange={(e) => set({ period: 'custom', from, to: e.target.value })}
                className="w-40"
              />
            </>
          ) : null}
        </div>
      </div>

      {customError ? <Alert tone="warning">{customError}</Alert> : null}

      {pnl.isError ? (
        <Card>
          <ErrorState error={pnl.error} title="Could not load Profit & Loss" onRetry={() => void pnl.refetch()} />
        </Card>
      ) : !data ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading Profit & Loss">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-80 w-full" />
        </div>
      ) : (
        <div className={cn('space-y-5', pnl.isFetching && 'opacity-70 transition-opacity')}>
          <section aria-label="Totals for the period" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Income"
              value={formatMoney(data.totals.income, currency)}
              detail={`${data.totals.sales.toLocaleString('en-US')} ${data.totals.sales === 1 ? 'sale' : 'sales'}`}
            />
            <Tile label="Expenses" value={formatMoney(data.totals.expenses, currency)} />
            <Tile
              label={net < 0 ? 'Net loss' : 'Net profit'}
              value={
                <span className="inline-flex items-center gap-1.5">
                  {net < 0 ? (
                    <TrendingDown className="size-5" aria-hidden />
                  ) : (
                    <TrendingUp className="size-5" aria-hidden />
                  )}
                  {signedMoney(data.totals.net, currency)}
                </span>
              }
              tone={net < 0 ? 'loss' : net > 0 ? 'gain' : undefined}
            />
            <Tile
              label="Profit margin"
              value={data.totals.margin === null ? '—' : formatPercent(data.totals.margin)}
              detail={data.totals.margin === null ? 'No income in this period' : 'Net profit ÷ income'}
            />
          </section>

          {empty ? (
            <Card>
              <EmptyState
                title="Nothing recorded in this period"
                description="Record sales and expenses, or choose another period."
              />
            </Card>
          ) : (
            <div className="grid gap-5 lg:grid-cols-3">
              <Card className="flex flex-col lg:col-span-2" aria-labelledby="pnl-chart-title">
                <CardHeader
                  id="pnl-chart-title"
                  title="Income and expenses by month"
                  actions={
                    <div className="flex gap-3">
                      <LegendSwatch color={INCOME} label="Income" />
                      <LegendSwatch color={EXPENSES} label="Expenses" />
                    </div>
                  }
                />
                <div
                  className="h-72 px-2 pb-4 lg:h-auto lg:min-h-72 lg:flex-1"
                  role="img"
                  aria-label="Monthly income and expenses. Exact values are in the statement below."
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.months} margin={{ top: 8, right: 16, bottom: 0, left: 8 }} barGap={2}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis
                        dataKey="label"
                        tickFormatter={(l: string) => l.slice(0, 3)}
                        tick={{ fill: AXIS_TEXT, fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v: number) => formatMoney(v, currency, { compact: true })}
                        tick={{ fill: AXIS_TEXT, fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                        width={64}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgb(16 24 40 / 0.04)' }}
                        content={<ChartTooltip currency={currency} />}
                      />
                      <Bar
                        dataKey={(m: ProfitLossMonth) => Number(m.income)}
                        name="Income"
                        fill={INCOME}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                      <Bar
                        dataKey={(m: ProfitLossMonth) => Number(m.expenses)}
                        name="Expenses"
                        fill={EXPENSES}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card aria-labelledby="pnl-categories-title">
                <CardHeader
                  id="pnl-categories-title"
                  title="Where the money went"
                  description="Expenses by category"
                  actions={
                    can('recordExpenses') ? (
                      <Link to="/expenses/new" className="text-xs font-medium text-accent hover:underline">
                        Add expense
                      </Link>
                    ) : undefined
                  }
                />
                <CategoryBreakdown data={data} />
              </Card>
            </div>
          )}

          <Card aria-labelledby="pnl-statement-title">
            <CardHeader
              id="pnl-statement-title"
              title="Monthly statement"
              description={`${data.months[0]?.label} – ${data.months.at(-1)?.label}, newest first`}
            />
            <Statement data={data} />
          </Card>
        </div>
      )}
    </div>
  );
}
