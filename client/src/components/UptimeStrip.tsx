import type { CheckResult } from '../types';
import { formatClockTime, formatLatency } from '../utils/format';

interface UptimeStripProps {
  checks: CheckResult[];
  slots?: number;
}

const BAR_COLORS: Record<CheckResult['status'], string> = {
  UP: 'bg-emerald-500/85 hover:bg-emerald-400',
  DEGRADED: 'bg-amber-500/85 hover:bg-amber-400',
  DOWN: 'bg-rose-500/90 hover:bg-rose-400',
};

export function UptimeStrip({ checks, slots = 20 }: UptimeStripProps) {
  // Incoming checks are newest-first; reverse to show chronological order left-to-right.
  const chronological = [...checks].slice(0, slots).reverse();
  const emptySlots = Math.max(0, slots - chronological.length);

  return (
    <div className="flex items-center gap-[3px]" aria-label="Recent check status bars">
      {Array.from({ length: emptySlots }).map((_, idx) => (
        <span
          key={`empty-${idx}`}
          className="h-4 w-1.5 rounded-[2px] bg-zinc-800/80"
          title="No data"
        />
      ))}
      {chronological.map((check) => (
        <span
          key={check.id}
          className={`h-4 w-1.5 rounded-[2px] transition-colors ${BAR_COLORS[check.status]}`}
          title={`${formatClockTime(check.checkedAt)} • ${check.status} • ${
            check.statusCode ?? 'ERR'
          } • ${formatLatency(check.latencyMs)}`}
        />
      ))}
    </div>
  );
}
