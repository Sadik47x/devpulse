import { useMemo, useState } from 'react';
import type { CheckResult } from '../types';
import { formatClockTime, formatLatency } from '../utils/format';

interface LatencyChartProps {
  checks: CheckResult[];
  degradedThresholdMs: number;
}

const CHART_WIDTH = 680;
const CHART_HEIGHT = 210;
const PAD = { top: 18, right: 16, bottom: 28, left: 48 };

export function LatencyChart({ checks, degradedThresholdMs }: LatencyChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo(() => {
    const ordered = [...checks].slice(0, 60).reverse();
    if (ordered.length === 0) return null;

    const maxData = Math.max(...ordered.map((c) => c.latencyMs), 40);
    const yMax = Math.max(Math.ceil((maxData * 1.18) / 10) * 10, degradedThresholdMs > maxData * 1.6 ? maxData * 1.25 : degradedThresholdMs * 1.15);

    const innerW = CHART_WIDTH - PAD.left - PAD.right;
    const innerH = CHART_HEIGHT - PAD.top - PAD.bottom;

    const coords = ordered.map((check, idx) => {
      const x =
        ordered.length === 1
          ? PAD.left + innerW / 2
          : PAD.left + (idx / (ordered.length - 1)) * innerW;
      const y = PAD.top + innerH - (Math.min(check.latencyMs, yMax) / yMax) * innerH;
      return { check, x, y };
    });

    const linePath = coords
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    const first = coords[0]!;
    const last = coords[coords.length - 1]!;
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(PAD.top + innerH).toFixed(
      1
    )} L ${first.x.toFixed(1)} ${(PAD.top + innerH).toFixed(1)} Z`;

    const thresholdY =
      degradedThresholdMs <= yMax
        ? PAD.top + innerH - (degradedThresholdMs / yMax) * innerH
        : null;

    const yTicks = [0, 0.33, 0.66, 1].map((ratio) => ({
      value: Math.round(yMax * ratio),
      y: PAD.top + innerH - ratio * innerH,
    }));

    return { coords, linePath, areaPath, thresholdY, yTicks, innerH };
  }, [checks, degradedThresholdMs]);

  if (!points) {
    return (
      <div className="flex h-[210px] items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 text-xs text-zinc-500">
        No checks recorded yet. Click &ldquo;Ping Now&rdquo; to capture the first latency sample.
      </div>
    );
  }

  const activePoint =
    hoverIdx !== null && points.coords[hoverIdx] ? points.coords[hoverIdx] : null;

  return (
    <div className="relative rounded-lg border border-zinc-800/90 bg-[#0b0e14] p-3">
      <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-400">
        <span>Response Latency (last {points.coords.length} checks)</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-3 bg-emerald-400" />
            Latency
          </span>
          {points.thresholdY !== null && (
            <span className="inline-flex items-center gap-1.5 text-amber-400/90">
              <span className="h-[1px] w-3 border-t border-dashed border-amber-400/80" />
              Degraded ({degradedThresholdMs} ms)
            </span>
          )}
        </div>
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-[190px] w-full overflow-visible select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="pulseArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {points.yTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={PAD.left}
                x2={CHART_WIDTH - PAD.right}
                y1={tick.y}
                y2={tick.y}
                stroke="#1c2029"
                strokeWidth="1"
              />
              <text
                x={PAD.left - 8}
                y={tick.y + 3}
                textAnchor="end"
                className="fill-zinc-500 font-mono text-[10px]"
              >
                {tick.value}
              </text>
            </g>
          ))}

          {points.thresholdY !== null && (
            <line
              x1={PAD.left}
              x2={CHART_WIDTH - PAD.right}
              y1={points.thresholdY}
              y2={points.thresholdY}
              stroke="#f59e0b"
              strokeOpacity="0.45"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          )}

          {points.coords.length > 1 && (
            <>
              <path d={points.areaPath} fill="url(#pulseArea)" />
              <path
                d={points.linePath}
                fill="none"
                stroke="#10b981"
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          )}

          {activePoint && (
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={PAD.top}
              y2={PAD.top + points.innerH}
              stroke="#3f3f46"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {points.coords.map((pt, idx) => {
            const isHovered = hoverIdx === idx;
            const fill =
              pt.check.status === 'DOWN'
                ? '#f43f5e'
                : pt.check.status === 'DEGRADED'
                  ? '#f59e0b'
                  : '#10b981';

            return (
              <g key={pt.check.id}>
                {(pt.check.status !== 'UP' || isHovered || points.coords.length === 1) && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 4.5 : 3}
                    fill={fill}
                    stroke="#0b0e14"
                    strokeWidth="1.5"
                  />
                )}
                <rect
                  x={pt.x - 7}
                  y={PAD.top}
                  width={14}
                  height={points.innerH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            );
          })}

          {points.coords.length >= 2 && (
            <>
              <text
                x={PAD.left}
                y={CHART_HEIGHT - 6}
                textAnchor="start"
                className="fill-zinc-500 font-mono text-[10px]"
              >
                {formatClockTime(points.coords[0]!.check.checkedAt)}
              </text>
              <text
                x={CHART_WIDTH - PAD.right}
                y={CHART_HEIGHT - 6}
                textAnchor="end"
                className="fill-zinc-500 font-mono text-[10px]"
              >
                {formatClockTime(points.coords[points.coords.length - 1]!.check.checkedAt)}
              </text>
            </>
          )}
        </svg>

        {activePoint && (
          <div className="pointer-events-none absolute top-1 right-2 rounded-md border border-zinc-700/80 bg-zinc-950/95 px-2.5 py-1.5 text-[11px] shadow-lg">
            <div className="flex items-center gap-2 font-mono">
              <span
                className={
                  activePoint.check.status === 'DOWN'
                    ? 'text-rose-400'
                    : activePoint.check.status === 'DEGRADED'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }
              >
                {activePoint.check.status}
              </span>
              <span className="text-zinc-300">{formatLatency(activePoint.check.latencyMs)}</span>
              <span className="text-zinc-500">
                HTTP {activePoint.check.statusCode ?? 'ERR'}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
              {formatClockTime(activePoint.check.checkedAt)}
              {activePoint.check.errorMessage ? ` • ${activePoint.check.errorMessage}` : ''}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
