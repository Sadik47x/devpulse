import { useState } from 'react';
import {
  Activity,
  Bell,
  ExternalLink,
  Pause,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react';
import type { MonitorDetail } from '../types';
import {
  formatClockTime,
  formatDuration,
  formatInterval,
  formatLatency,
  formatRelativeTime,
} from '../utils/format';
import { LatencyChart } from './LatencyChart';
import { StatusBadge } from './StatusBadge';

interface MonitorInspectorProps {
  detail: MonitorDetail | null;
  loading: boolean;
  pinging: boolean;
  testingAlert: boolean;
  onPingNow: (id: string) => Promise<void>;
  onTestAlert: (id: string) => Promise<void>;
  onToggleEnabled: (id: string, enabled: boolean) => Promise<void>;
  onEdit: () => void;
  onDelete: (id: string) => Promise<void>;
}

type InspectorTab = 'checks' | 'incidents' | 'alerts';

export function MonitorInspector({
  detail,
  loading,
  pinging,
  testingAlert,
  onPingNow,
  onTestAlert,
  onToggleEnabled,
  onEdit,
  onDelete,
}: MonitorInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('checks');
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (loading && !detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-xl border border-zinc-800/80 bg-[#0d1016] text-xs text-zinc-500">
        Loading monitor telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#0d1016]/50 px-6 text-center">
        <Activity className="mb-2 h-6 w-6 text-zinc-600" />
        <p className="text-sm font-medium text-zinc-300">Select a monitor to inspect</p>
        <p className="mt-1 text-xs text-zinc-500">
          View p50/p95/p99 latency distributions, check logs, and incident history.
        </p>
      </div>
    );
  }

  const { monitor, metrics, checks, incidents, alerts } = detail;

  const statCells = [
    { label: 'Uptime', value: `${metrics.uptimePercent}%`, accent: metrics.uptimePercent >= 99 ? 'text-emerald-400' : 'text-amber-400' },
    { label: 'p50 Latency', value: formatLatency(metrics.p50LatencyMs) },
    { label: 'p95 Latency', value: formatLatency(metrics.p95LatencyMs) },
    { label: 'p99 Latency', value: formatLatency(metrics.p99LatencyMs) },
    { label: 'Avg', value: formatLatency(metrics.avgLatencyMs) },
    { label: 'Checks', value: `${metrics.successfulChecks}/${metrics.totalChecks}` },
  ];

  return (
    <div className="space-y-4 rounded-xl border border-zinc-800/90 bg-[#0d1016] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="truncate text-base font-semibold text-zinc-100">{monitor.name}</h2>
            <StatusBadge status={monitor.status} enabled={monitor.enabled} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
              {monitor.method}
            </span>
            <a
              href={monitor.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <span className="truncate">{monitor.url}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <span className="text-zinc-600">•</span>
            <span className="font-mono text-[11px] text-zinc-500">
              Every {formatInterval(monitor.intervalSeconds)}
            </span>
            <span className="text-zinc-600">•</span>
            <span className="text-[11px] text-zinc-500">
              Last checked {formatRelativeTime(monitor.lastCheckedAt)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={pinging}
            onClick={() => void onPingNow(monitor.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <Activity className={`h-3.5 w-3.5 ${pinging ? 'animate-spin' : ''}`} />
            {pinging ? 'Pinging...' : 'Ping Now'}
          </button>

          {monitor.webhookUrl && (
            <button
              type="button"
              disabled={testingAlert}
              onClick={() => void onTestAlert(monitor.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
              title="Send test webhook payload"
            >
              <Bell className="h-3.5 w-3.5" />
              {testingAlert ? 'Sending...' : 'Test Alert'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void onToggleEnabled(monitor.id, !monitor.enabled)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
            title={monitor.enabled ? 'Pause monitor' : 'Resume monitor'}
          >
            {monitor.enabled ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Resume
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onEdit}
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
            title="Edit monitor"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>

          {confirmDelete ? (
            <div className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false);
                  void onDelete(monitor.id);
                }}
                className="text-[11px] font-semibold text-rose-300 hover:text-rose-200"
              >
                Confirm
              </button>
              <span className="text-zinc-600">/</span>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-400"
              title="Delete monitor"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {statCells.map((cell) => (
          <div
            key={cell.label}
            className="rounded-lg border border-zinc-800/80 bg-[#0b0e14] px-3 py-2"
          >
            <div className="text-[11px] text-zinc-500">{cell.label}</div>
            <div className={`mt-0.5 font-mono text-sm font-semibold ${cell.accent ?? 'text-zinc-100'}`}>
              {cell.value}
            </div>
          </div>
        ))}
      </div>

      <LatencyChart checks={checks} degradedThresholdMs={monitor.degradedThresholdMs} />

      <div>
        <div className="mb-2.5 flex items-center gap-1 border-b border-zinc-800/80">
          {(
            [
              { id: 'checks', label: `Checks (${checks.length})` },
              { id: 'incidents', label: `Incidents (${incidents.length})` },
              { id: 'alerts', label: `Webhook Logs (${alerts.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                tab === item.id
                  ? 'border-emerald-400 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'checks' && (
          <div className="max-h-64 overflow-y-auto rounded-lg border border-zinc-800/80 bg-[#0b0e14]">
            {checks.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">No check history yet.</div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-zinc-800 bg-[#0d1118] text-[11px] text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">HTTP</th>
                    <th className="px-3 py-2 font-medium">Latency</th>
                    <th className="px-3 py-2 font-medium">Detail</th>
                    <th className="px-3 py-2 text-right font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {checks.slice(0, 30).map((check) => (
                    <tr key={check.id} className="hover:bg-zinc-900/40">
                      <td className="px-3 py-2">
                        <StatusBadge status={check.status} compact />
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-300">
                        {check.statusCode ?? 'ERR'}
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-200">
                        {formatLatency(check.latencyMs)}
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2 text-zinc-400">
                        {check.errorMessage ?? 'OK'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] text-zinc-500">
                        {formatClockTime(check.checkedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'incidents' && (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {incidents.length === 0 ? (
              <div className="rounded-lg border border-zinc-800/80 bg-[#0b0e14] p-6 text-center text-xs text-zinc-500">
                No incidents recorded for this endpoint.
              </div>
            ) : (
              incidents.map((incident) => (
                <div
                  key={incident.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#0b0e14] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          incident.status === 'OPEN'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {incident.status}
                      </span>
                      <span className="truncate text-xs font-medium text-zinc-200">
                        {incident.reason}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-zinc-500">
                      Started {formatClockTime(incident.startedAt)}
                      {incident.resolvedAt ? ` • Resolved ${formatClockTime(incident.resolvedAt)}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-xs text-zinc-300">
                    {formatDuration(incident.durationMs)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'alerts' && (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {alerts.length === 0 ? (
              <div className="rounded-lg border border-zinc-800/80 bg-[#0b0e14] p-6 text-center text-xs text-zinc-500">
                No webhook deliveries recorded yet.
              </div>
            ) : (
              alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#0b0e14] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          alert.success
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {alert.success ? `HTTP ${alert.statusCode ?? 200}` : 'FAILED'}
                      </span>
                      <span className="font-mono text-xs text-zinc-200">{alert.eventType}</span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                      {alert.errorMessage ?? alert.webhookUrl}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                    {formatClockTime(alert.deliveredAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
