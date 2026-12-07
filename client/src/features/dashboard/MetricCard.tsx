import type { Comparison } from '@nexus/shared';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Skeleton } from '../../components/ui/States';
import { formatChange } from '../../lib/format';
import { cn } from '../../lib/cn';

interface MetricCardProps {
  label: string;
  value: ReactNode;
  comparison: Comparison | null;
  /** Whether a comparison was requested (controls the "no previous data" message). */
  comparing: boolean;
  formatPrevious?: (previous: Comparison['previous']) => string;
  footnote?: ReactNode;
}

function ChangeIndicator({
  comparison,
  formatPrevious,
}: {
  comparison: Comparison;
  formatPrevious?: MetricCardProps['formatPrevious'];
}) {
  if (comparison.change === null || comparison.trend === null) {
    return <p className="text-xs text-ink-subtle">No previous-period data</p>;
  }
  const { trend } = comparison;
  const Icon = trend === 'up' ? ArrowUpRight : trend === 'down' ? ArrowDownRight : ArrowRight;
  const tone =
    trend === 'up'
      ? 'text-success bg-success-soft'
      : trend === 'down'
        ? 'text-danger bg-danger-soft'
        : 'text-ink-muted bg-canvas';
  const word = trend === 'up' ? 'Up' : trend === 'down' ? 'Down' : 'No change';
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-subtle">
      <span className={cn('inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium tabular', tone)}>
        <Icon className="size-3.5" aria-hidden />
        <span className="sr-only">{word} </span>
        {formatChange(comparison.change)}
      </span>
      <span>vs {formatPrevious ? formatPrevious(comparison.previous) : comparison.previous} prev.</span>
    </p>
  );
}

export function MetricCard({ label, value, comparison, comparing, formatPrevious, footnote }: MetricCardProps) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 shadow-card">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p className="text-2xl font-semibold tracking-tight text-ink">{value}</p>
      <div className="min-h-5">
        {comparing && comparison ? <ChangeIndicator comparison={comparison} formatPrevious={formatPrevious} /> : null}
        {comparing && !comparison && footnote === undefined ? (
          <p className="text-xs text-ink-subtle">No previous-period data</p>
        ) : null}
        {footnote ? <p className="text-xs text-ink-subtle">{footnote}</p> : null}
      </div>
    </div>
  );
}

export function MetricCardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card" aria-hidden>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-32" />
      <Skeleton className="h-4 w-36" />
    </div>
  );
}
