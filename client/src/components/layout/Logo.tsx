import { cn } from '../../lib/cn';

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="8" fill={inverted ? '#ffffff' : '#0f172a'} />
        <path
          d="M9 22V10l14 12V10"
          fill="none"
          stroke={inverted ? '#2563eb' : '#60a5fa'}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className={cn('text-base font-semibold tracking-tight', inverted ? 'text-white' : 'text-ink')}>Nexus</span>
    </div>
  );
}
