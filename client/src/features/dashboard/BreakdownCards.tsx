import type { BreakdownItem, BreakdownsDto, OrdersReportDto } from '@nexus/shared';
import { CHANNEL_LABELS } from '@nexus/shared';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { StatusBadge } from '../../components/ui/Badge';
import { Card, CardHeader } from '../../components/ui/Card';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/States';
import { formatDateTime, formatMoney, formatNumber, formatPercent } from '../../lib/format';

interface QueryLike<T> {
  data?: T;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4 px-5 pb-5" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-2 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Ranked horizontal bars rendered in HTML: every bar is directly labelled with value and share. */
function BarList({ items, currency, caption }: { items: BreakdownItem[]; currency: string; caption: string }) {
  const max = Math.max(...items.map((i) => Number(i.revenue)), 0);
  return (
    <ul className="space-y-3.5 px-5 pb-5" aria-label={caption}>
      {items.map((item) => (
        <li key={item.key}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium text-ink">{item.label}</span>
            <span className="shrink-0 text-ink-muted tabular">
              <span className="font-semibold text-ink">{formatMoney(item.revenue, currency)}</span>
              {' · '}
              {formatPercent(item.share)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-canvas" aria-hidden>
            <div
              className="h-2 rounded-full bg-[#257de0]"
              style={{ width: `${max > 0 ? Math.max(2, (Number(item.revenue) / max) * 100) : 0}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-ink-subtle">{formatNumber(item.orders)} orders</p>
        </li>
      ))}
    </ul>
  );
}

export function BreakdownCard({
  title,
  description,
  query,
  pick,
  currency,
}: {
  title: string;
  description: string;
  query: QueryLike<BreakdownsDto>;
  pick: (d: BreakdownsDto) => BreakdownItem[];
  currency: string;
}) {
  const items = query.data ? pick(query.data) : [];
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : items.length === 0 ? (
        <EmptyState title="No revenue in this period" />
      ) : (
        <BarList items={items} currency={currency} caption={title} />
      )}
    </Card>
  );
}

export function TopProductsCard({ query, currency }: { query: QueryLike<BreakdownsDto>; currency: string }) {
  const products = query.data?.topProducts ?? [];
  return (
    <Card>
      <CardHeader title="Top products" description="By revenue in the selected range" />
      {query.isPending ? (
        <ListSkeleton rows={5} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : products.length === 0 ? (
        <EmptyState title="No product sales in this period" />
      ) : (
        <ol className="divide-y divide-line px-5 pb-3">
          {products.map((p, index) => (
            <li key={p.productId} className="flex items-center gap-3 py-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-canvas text-xs font-semibold text-ink-muted">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                <p className="text-xs text-ink-subtle">
                  {p.category} · {formatNumber(p.unitsSold)} units
                </p>
              </div>
              <span className="text-sm font-semibold text-ink tabular">{formatMoney(p.revenue, currency)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function RecentOrdersCard({
  query,
  timezone,
  reportHref,
}: {
  query: QueryLike<OrdersReportDto>;
  timezone: string;
  reportHref: string;
}) {
  const orders = query.data?.items ?? [];
  return (
    <Card className="lg:col-span-2">
      <CardHeader
        title="Recent orders"
        description="Latest orders in the selected range, all statuses"
        actions={
          <Link
            to={reportHref}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            View report <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        }
      />
      {query.isPending ? (
        <ListSkeleton rows={5} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : orders.length === 0 ? (
        <EmptyState title="No orders in this period" />
      ) : (
        <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Recent orders</caption>
            <thead className="text-xs text-ink-muted">
              <tr>
                <th className="py-2 font-medium">Order</th>
                <th className="py-2 font-medium">Customer</th>
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Channel</th>
                <th className="py-2 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-line">
                  <td className="py-2.5 font-medium text-ink">
                    <Link to={`/sales/${o.id}`} className="hover:text-accent hover:underline">
                      {o.reference}
                    </Link>
                  </td>
                  <td className="max-w-[12rem] truncate py-2.5 text-ink">{o.customer.name}</td>
                  <td className="py-2.5 whitespace-nowrap text-ink-muted">{formatDateTime(o.orderDate, timezone)}</td>
                  <td className="py-2.5 text-ink-muted">{CHANNEL_LABELS[o.channel]}</td>
                  <td className="py-2.5">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="py-2.5 text-right font-medium text-ink tabular">{formatMoney(o.total, o.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
