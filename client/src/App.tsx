import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from './api';
import { MonitorInspector } from './components/MonitorInspector';
import { MonitorModal } from './components/MonitorModal';
import { StatusBadge } from './components/StatusBadge';
import { UptimeStrip } from './components/UptimeStrip';
import type {
  DashboardSummary,
  Incident,
  Monitor,
  MonitorDetail,
  MonitorFormPayload,
  MonitorListItem,
  MonitorStatus,
} from './types';
import {
  formatDuration,
  formatLatency,
  formatRelativeTime,
} from './utils/format';

type StatusFilter = 'ALL' | MonitorStatus;
type ActiveView = 'monitors' | 'incidents';

export default function App() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [monitors, setMonitors] = useState<MonitorListItem[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MonitorDetail | null>(null);

  const [view, setView] = useState<ActiveView>('monitors');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [testingAlertId, setTestingAlertId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [sseConnected, setSseConnected] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMonitor, setEditingMonitor] = useState<Monitor | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'error', text: string) => {
    setNotice({ kind, text });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const loadOverview = useCallback(async () => {
    try {
      const [summaryData, monitorsData, incidentsData] = await Promise.all([
        api.getSummary(),
        api.listMonitors(),
        api.listIncidents(),
      ]);
      setSummary(summaryData);
      setMonitors(monitorsData);
      setIncidents(incidentsData);
      setSelectedId((prev) => {
        if (prev && monitorsData.some((m) => m.id === prev)) return prev;
        return monitorsData[0]?.id ?? null;
      });
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoadingList(false);
    }
  }, [showNotice]);

  const loadDetail = useCallback(async (id: string) => {
    setLoadingDetail(true);
    try {
      const data = await api.getMonitorDetail(id);
      setDetail(data);
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    const source = new EventSource('/api/stream');

    const handleSync = () => {
      void loadOverview();
      if (selectedId) {
        void loadDetail(selectedId);
      }
    };

    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    const events = [
      'check.completed',
      'incident.opened',
      'incident.resolved',
      'alert.delivered',
      'monitor.created',
      'monitor.updated',
      'monitor.deleted',
    ];
    for (const eventName of events) {
      source.addEventListener(eventName, handleSync);
    }

    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [loadOverview, loadDetail, selectedId]);

  const filteredMonitors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monitors.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.url.toLowerCase().includes(q);
    });
  }, [monitors, statusFilter, searchQuery]);

  const handleSaveMonitor = async (payload: MonitorFormPayload, existingId?: string) => {
    if (existingId) {
      const updated = await api.updateMonitor(existingId, payload);
      showNotice('ok', `Updated ${updated.name}`);
    } else {
      const created = await api.createMonitor(payload);
      setSelectedId(created.id);
      showNotice('ok', `Monitor "${created.name}" created`);
      // Run an initial check immediately so the dashboard populates right away.
      await api.triggerCheck(created.id).catch(() => undefined);
    }
    await loadOverview();
  };

  const handlePingNow = async (id: string) => {
    setPingingId(id);
    try {
      const res = await api.triggerCheck(id);
      showNotice(
        res.check.ok ? 'ok' : 'error',
        `${res.monitor.name}: ${res.check.status} (${formatLatency(res.check.latencyMs)})`
      );
      await loadOverview();
      if (selectedId === id) {
        await loadDetail(id);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Check failed');
    } finally {
      setPingingId(null);
    }
  };

  const handleTestAlert = async (id: string) => {
    setTestingAlertId(id);
    try {
      const { delivery } = await api.testAlert(id);
      showNotice(
        delivery.success ? 'ok' : 'error',
        delivery.success
          ? `Test webhook delivered (HTTP ${delivery.statusCode ?? 200})`
          : `Webhook failed: ${delivery.errorMessage ?? 'Unknown error'}`
      );
      if (selectedId === id) {
        await loadDetail(id);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Webhook test failed');
    } finally {
      setTestingAlertId(null);
    }
  };

  const handleToggleEnabled = async (id: string, enabled: boolean) => {
    try {
      await api.updateMonitor(id, { enabled });
      showNotice('ok', enabled ? 'Monitor resumed' : 'Monitor paused');
      await loadOverview();
      if (selectedId === id) {
        await loadDetail(id);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDeleteMonitor = async (id: string) => {
    try {
      await api.deleteMonitor(id);
      showNotice('ok', 'Monitor deleted');
      if (selectedId === id) setSelectedId(null);
      await loadOverview();
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleLoadSamples = async () => {
    setSeeding(true);
    try {
      const res = await api.seedDemo();
      showNotice('ok', `Loaded ${res.seeded} sample monitors`);
      await loadOverview();
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to load sample monitors');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090b0f] text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#090b0f]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 text-emerald-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2 12h4l3-7 4 14 3-7h6" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tracking-tight text-white">DevPulse</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      sseConnected
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        sseConnected ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    {sseConnected ? 'Live' : 'Connecting'}
                  </span>
                </div>
                <p className="hidden text-[11px] text-zinc-500 sm:block">
                  API Uptime &amp; Latency Monitor
                </p>
              </div>
            </div>

            <nav className="hidden items-center gap-1 rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-0.5 sm:flex">
              <button
                type="button"
                onClick={() => setView('monitors')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  view === 'monitors'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Monitors
              </button>
              <button
                type="button"
                onClick={() => setView('incidents')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                  view === 'incidents'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Incidents
                {(summary?.openIncidents ?? 0) > 0 && (
                  <span className="rounded-full bg-rose-500/20 px-1.5 py-0.2 font-mono text-[10px] text-rose-300">
                    {summary?.openIncidents}
                  </span>
                )}
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadOverview();
                if (selectedId) void loadDetail(selectedId);
              }}
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
              title="Refresh data"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingMonitor(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              New Monitor
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {notice && (
          <div
            className={`rounded-lg border px-3.5 py-2 text-xs ${
              notice.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {notice.text}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/80 bg-[#0d1016] px-4 py-3">
            <div className="text-[11px] text-zinc-500">Operational</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold text-emerald-400">
                {summary?.upCount ?? 0}
              </span>
              <span className="font-mono text-xs text-zinc-500">
                / {summary?.totalMonitors ?? 0} monitors
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-[#0d1016] px-4 py-3">
            <div className="text-[11px] text-zinc-500">Open Incidents</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`font-mono text-xl font-semibold ${
                  (summary?.openIncidents ?? 0) > 0 ? 'text-rose-400' : 'text-zinc-100'
                }`}
              >
                {summary?.openIncidents ?? 0}
              </span>
              {(summary?.downCount ?? 0) > 0 && (
                <span className="font-mono text-xs text-rose-400/80">
                  {summary?.downCount} down
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-[#0d1016] px-4 py-3">
            <div className="text-[11px] text-zinc-500">Overall Uptime</div>
            <div className="mt-1 font-mono text-xl font-semibold text-zinc-100">
              {summary ? `${summary.overallUptimePercent}%` : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-[#0d1016] px-4 py-3">
            <div className="text-[11px] text-zinc-500">Avg p95 Latency</div>
            <div className="mt-1 font-mono text-xl font-semibold text-zinc-100">
              {formatLatency(summary?.avgP95LatencyMs)}
            </div>
          </div>
        </section>

        <div className="flex gap-1 sm:hidden">
          <button
            type="button"
            onClick={() => setView('monitors')}
            className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              view === 'monitors'
                ? 'border-zinc-700 bg-zinc-800 text-white'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
            }`}
          >
            Monitors
          </button>
          <button
            type="button"
            onClick={() => setView('incidents')}
            className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              view === 'incidents'
                ? 'border-zinc-700 bg-zinc-800 text-white'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
            }`}
          >
            Incidents ({incidents.length})
          </button>
        </div>

        {view === 'incidents' ? (
          <section className="rounded-xl border border-zinc-800/90 bg-[#0d1016]">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                Incident Timeline
              </div>
              <span className="font-mono text-xs text-zinc-500">
                {incidents.length} total
              </span>
            </div>

            {incidents.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                No outages recorded yet. All monitored endpoints are healthy.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/70">
                {incidents.map((incident) => (
                  <div
                    key={incident.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-900/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            incident.status === 'OPEN'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {incident.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(incident.monitorId);
                            setView('monitors');
                          }}
                          className="text-xs font-semibold text-zinc-100 hover:text-emerald-400"
                        >
                          {incident.monitorName ?? incident.monitorId}
                        </button>
                        <span className="text-xs text-zinc-400">{incident.reason}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-zinc-500">
                        {incident.monitorUrl} • Started {formatRelativeTime(incident.startedAt)}
                      </div>
                    </div>
                    <div className="font-mono text-xs text-zinc-300">
                      {formatDuration(incident.durationMs)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : monitors.length === 0 && !loadingList ? (
          <section className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#0d1016]/60 px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-zinc-100">No monitors configured yet</h2>
            <p className="mt-1.5 max-w-md text-xs text-zinc-400">
              Add an API endpoint to start tracking p50/p95 response latency and downtime alerts, or
              load sample endpoints to inspect the dashboard immediately.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setEditingMonitor(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Your First Monitor
              </button>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleLoadSamples()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
              >
                <Database className="h-3.5 w-3.5 text-emerald-400" />
                {seeding ? 'Loading Samples...' : 'Load Sample Endpoints'}
              </button>
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-5">
              <div className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-[#0d1016] p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by name or URL..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['ALL', 'UP', 'DEGRADED', 'DOWN'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        statusFilter === status
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {status === 'ALL' ? 'All' : status}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {filteredMonitors.map((monitor) => {
                  const isSelected = monitor.id === selectedId;
                  return (
                    <div
                      key={monitor.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedId(monitor.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(monitor.id);
                        }
                      }}
                      className={`cursor-pointer rounded-xl border p-3.5 transition ${
                        isSelected
                          ? 'border-emerald-500/50 bg-[#111620]'
                          : 'border-zinc-800/80 bg-[#0d1016] hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-zinc-100">
                              {monitor.name}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                            {monitor.method} {monitor.url}
                          </div>
                        </div>
                        <StatusBadge status={monitor.status} enabled={monitor.enabled} compact />
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-3">
                        <UptimeStrip checks={monitor.recentChecks} slots={18} />
                        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px]">
                          <span className="text-zinc-400">{monitor.metrics.uptimePercent}%</span>
                          <span className="text-zinc-200">
                            {formatLatency(monitor.metrics.p95LatencyMs)}
                            <span className="ml-0.5 text-[10px] text-zinc-500">p95</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {filteredMonitors.length === 0 && (
                  <div className="rounded-xl border border-zinc-800/80 bg-[#0d1016] p-6 text-center text-xs text-zinc-500">
                    No monitors match your filter.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7">
              <MonitorInspector
                detail={detail}
                loading={loadingDetail}
                pinging={pingingId === detail?.monitor.id}
                testingAlert={testingAlertId === detail?.monitor.id}
                onPingNow={handlePingNow}
                onTestAlert={handleTestAlert}
                onToggleEnabled={handleToggleEnabled}
                onEdit={() => {
                  if (!detail) return;
                  setEditingMonitor(detail.monitor);
                  setModalOpen(true);
                }}
                onDelete={handleDeleteMonitor}
              />
            </div>
          </section>
        )}
      </main>

      {modalOpen && (
        <MonitorModal
          initialMonitor={editingMonitor}
          onClose={() => {
            setModalOpen(false);
            setEditingMonitor(null);
          }}
          onSave={handleSaveMonitor}
        />
      )}
    </div>
  );
}
