import type { MonitorStatus } from '../types';

interface StatusBadgeProps {
  status: MonitorStatus;
  enabled?: boolean;
  compact?: boolean;
}

const STATUS_STYLES: Record<
  MonitorStatus,
  { label: string; badge: string; dot: string; pulse?: boolean }
> = {
  UP: {
    label: 'Operational',
    badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
    dot: 'bg-emerald-400',
    pulse: true,
  },
  DEGRADED: {
    label: 'Degraded',
    badge: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
    dot: 'bg-amber-400',
  },
  DOWN: {
    label: 'Down',
    badge: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
    dot: 'bg-rose-400',
    pulse: true,
  },
  UNKNOWN: {
    label: 'Pending',
    badge: 'bg-zinc-500/10 text-zinc-400 border-zinc-600/30',
    dot: 'bg-zinc-500',
  },
};

export function StatusBadge({ status, enabled = true, compact = false }: StatusBadgeProps) {
  if (!enabled) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/60 bg-zinc-800/70 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" />
        Paused
      </span>
    );
  }

  const style = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.badge}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {style.pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${style.dot}`}
          />
        )}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${style.dot}`} />
      </span>
      {compact ? status : style.label}
    </span>
  );
}
