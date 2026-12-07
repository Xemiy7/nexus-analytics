import { DATE_PRESET_LABELS, type DatePreset } from '@nexus/shared';
import { CalendarRange } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Field';
import { cn } from '../../lib/cn';
import type { DashboardParams } from './useDashboard';

const PRESETS: DatePreset[] = ['last_7_days', 'last_30_days', 'last_90_days', 'custom'];
const SHORT: Record<DatePreset, string> = {
  last_7_days: '7D',
  last_30_days: '30D',
  last_90_days: '90D',
  custom: 'Custom',
};

interface Props {
  params: DashboardParams;
  onChange: (patch: Partial<DashboardParams>) => void;
  /** Resolved dates of the current range, used to prefill the custom inputs. */
  resolved?: { from: string; to: string };
}

export function DateRangeControl({ params, onChange, resolved }: Props) {
  const [customOpen, setCustomOpen] = useState(params.preset === 'custom');
  const [from, setFrom] = useState(params.from ?? resolved?.from ?? '');
  const [to, setTo] = useState(params.to ?? resolved?.to ?? '');
  const [error, setError] = useState<string | null>(null);

  function applyCustom(e: FormEvent) {
    e.preventDefault();
    if (!from || !to) return setError('Choose both dates.');
    if (from > to) return setError('The end date must be on or after the start date.');
    setError(null);
    onChange({ preset: 'custom', from, to });
  }

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Date range"
          className="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-sm"
        >
          {PRESETS.map((preset) => {
            const active =
              preset === 'custom' ? customOpen || params.preset === 'custom' : params.preset === preset && !customOpen;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                title={DATE_PRESET_LABELS[preset]}
                onClick={() => {
                  if (preset === 'custom') {
                    setFrom(params.from ?? resolved?.from ?? '');
                    setTo(params.to ?? resolved?.to ?? '');
                    setCustomOpen(true);
                  } else {
                    setCustomOpen(false);
                    onChange({ preset, from: undefined, to: undefined });
                  }
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  active ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink',
                )}
              >
                <span className="sr-only">{DATE_PRESET_LABELS[preset]}</span>
                <span aria-hidden>{SHORT[preset]}</span>
              </button>
            );
          })}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-muted select-none">
          <input
            type="checkbox"
            className="peer sr-only"
            checked={params.compare}
            onChange={(e) => onChange({ compare: e.target.checked })}
          />
          <span
            aria-hidden
            className="relative h-5 w-9 rounded-full bg-line-strong transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-4"
          />
          Compare to previous period
        </label>
      </div>
      {customOpen ? (
        <form onSubmit={applyCustom} className="flex flex-wrap items-end gap-2" aria-label="Custom date range">
          <label className="text-xs text-ink-muted">
            <span className="mb-1 block">From</span>
            <Input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
              className="h-8 w-40"
              required
            />
          </label>
          <label className="text-xs text-ink-muted">
            <span className="mb-1 block">To</span>
            <Input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
              className="h-8 w-40"
              required
            />
          </label>
          <Button type="submit" size="sm" icon={<CalendarRange className="size-3.5" aria-hidden />}>
            Apply
          </Button>
          {error ? (
            <p role="alert" className="w-full text-xs text-danger sm:text-right">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
