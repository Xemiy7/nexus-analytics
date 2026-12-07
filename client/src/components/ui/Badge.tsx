import { ORDER_STATUS_LABELS, ROLE_LABELS, type OrderStatus, type Role } from '@nexus/shared';
import { CheckCircle2, CircleDashed, Clock, CreditCard, RotateCcw, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const tones: Record<Tone, string> = {
  neutral: 'bg-canvas text-ink-muted ring-line',
  info: 'bg-accent-soft text-accent-hover ring-accent/20',
  success: 'bg-success-soft text-success ring-success/20',
  warning: 'bg-warning-soft text-warning ring-warning/20',
  danger: 'bg-danger-soft text-danger ring-danger/20',
};

export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        tones[tone],
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/** Status colour always comes with an icon and a text label, never colour alone. */
const STATUS_STYLE: Record<OrderStatus, { tone: Tone; Icon: typeof Clock }> = {
  pending: { tone: 'warning', Icon: Clock },
  paid: { tone: 'info', Icon: CreditCard },
  processing: { tone: 'info', Icon: CircleDashed },
  completed: { tone: 'success', Icon: CheckCircle2 },
  cancelled: { tone: 'neutral', Icon: XCircle },
  refunded: { tone: 'danger', Icon: RotateCcw },
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const { tone, Icon } = STATUS_STYLE[status];
  return (
    <Badge tone={tone} icon={<Icon className="size-3" aria-hidden />}>
      {ORDER_STATUS_LABELS[status]}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  return <Badge tone={role === 'owner' ? 'info' : 'neutral'}>{ROLE_LABELS[role]}</Badge>;
}
