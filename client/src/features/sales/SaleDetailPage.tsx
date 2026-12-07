import { CHANNEL_LABELS, isRevenueStatus, ORDER_SOURCE_LABELS, type OrderDetailDto } from '@nexus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errorMessage';
import { formatDateTime, formatMoney, formatNumber } from '../../lib/format';
import { useSession, useWorkspace } from '../auth/session';
import { useOrder } from './useCatalog';

export function SaleDetailPage() {
  const { id } = useParams();
  const order = useOrder(id);

  if (order.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading sale">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }
  if (order.isError) {
    return (
      <div className="space-y-4">
        <BackLink />
        <Card>
          <ErrorState error={order.error} title="Could not load this sale" onRetry={() => void order.refetch()} />
        </Card>
      </div>
    );
  }
  return <SaleDetail order={order.data} />;
}

function BackLink() {
  return (
    <Link to="/reports" className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink">
      <ArrowLeft className="size-3.5" aria-hidden /> Back to orders
    </Link>
  );
}

function SaleDetail({ order }: { order: OrderDetailDto }) {
  const workspace = useWorkspace();
  const { can } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const money = (value: string) => formatMoney(value, order.currency);
  const counts = isRevenueStatus(order.status);

  const remove = useMutation({
    mutationFn: () => api<void>(`/orders/${order.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirming(false);
      const orderKey = ['ws', workspace.id, 'order', order.id];
      toast.success(`Sale ${order.reference} deleted.`);
      navigate('/reports');
      // Refresh every other workspace query; the deleted sale's own query is dropped, not refetched (it would 404).
      void queryClient.invalidateQueries({
        queryKey: ['ws', workspace.id],
        predicate: (q) => !(q.queryKey[2] === 'order' && q.queryKey[3] === order.id),
      });
      queryClient.removeQueries({ queryKey: orderKey, exact: true });
    },
    onError: (err) => {
      setConfirming(false);
      toast.error(errorMessage(err));
    },
  });

  const source =
    order.source === 'import' && order.importJob
      ? `${ORDER_SOURCE_LABELS.import} (${order.importJob.filename})`
      : ORDER_SOURCE_LABELS[order.source];

  return (
    <div className="space-y-5">
      <div>
        <BackLink />
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-ink">Sale {order.reference}</h1>
              <StatusBadge status={order.status} />
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              {formatDateTime(order.orderDate, workspace.timezone)} · {order.customer.name}
            </p>
          </div>
          <div className="flex gap-2">
            {can('recordSales') ? (
              <Button
                variant="secondary"
                icon={<Pencil className="size-4" aria-hidden />}
                onClick={() => navigate(`/sales/${order.id}/edit`)}
              >
                Edit
              </Button>
            ) : null}
            {can('deleteSales') ? (
              <Button
                variant="secondary"
                icon={<Trash2 className="size-4" aria-hidden />}
                onClick={() => setConfirming(true)}
              >
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Card>
        <CardHeader title="Details" />
        <dl className="grid gap-x-6 gap-y-4 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Customer">
            {order.customer.name}
            {order.customer.email ? (
              <span className="block text-xs text-ink-subtle">{order.customer.email}</span>
            ) : null}
          </Info>
          <Info label="Sales channel">{CHANNEL_LABELS[order.channel]}</Info>
          <Info label="Revenue">
            {counts ? <Badge tone="success">Counted as revenue</Badge> : <Badge>Not counted as revenue</Badge>}
          </Info>
          <Info label="Source">{source}</Info>
          <Info label="Recorded by">{order.createdBy?.name ?? '—'}</Info>
          <Info label="Last updated">{formatDateTime(order.updatedAt, workspace.timezone)}</Info>
          {order.notes ? (
            <Info label="Notes" className="sm:col-span-2 lg:col-span-3">
              <span className="whitespace-pre-line">{order.notes}</span>
            </Info>
          ) : null}
        </dl>
      </Card>

      <Card>
        <CardHeader
          title="Items"
          description={`${formatNumber(order.items.length)} line${order.items.length === 1 ? '' : 's'}`}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-y border-line bg-canvas text-left text-xs font-medium text-ink-muted">
                <th scope="col" className="px-5 py-2">
                  Product
                </th>
                <th scope="col" className="px-3 py-2">
                  Category
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Qty
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Unit price
                </th>
                <th scope="col" className="px-5 py-2 text-right">
                  Line total
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5 text-ink">
                    {item.productName}
                    {item.sku ? <span className="block text-xs text-ink-subtle">{item.sku}</span> : null}
                  </td>
                  <td className="px-3 py-2.5 text-ink-muted">{item.category}</td>
                  <td className="px-3 py-2.5 text-right tabular">{formatNumber(item.quantity)}</td>
                  <td className="px-3 py-2.5 text-right tabular">{money(item.unitPrice)}</td>
                  <td className="px-5 py-2.5 text-right font-medium tabular">{money(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line">
                <th scope="row" colSpan={4} className="px-3 py-3 text-right text-sm font-medium text-ink-muted">
                  Total
                </th>
                <td
                  className="px-5 py-3 text-right text-base font-semibold text-ink tabular"
                  data-testid="sale-detail-total"
                >
                  {money(order.total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={confirming}
        title={`Delete sale ${order.reference}?`}
        description="The sale and its items are removed from every report and dashboard figure. This cannot be undone."
        confirmLabel="Delete sale"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

function Info({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium text-ink-subtle">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}
