import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { HttpMethod, Monitor, MonitorFormPayload } from '../types';

interface MonitorModalProps {
  initialMonitor?: Monitor | null;
  onClose: () => void;
  onSave: (payload: MonitorFormPayload, existingId?: string) => Promise<void>;
}

const PRESETS: Array<{
  label: string;
  name: string;
  url: string;
  expectedStatus: number;
  degradedThresholdMs: number;
}> = [
  {
    label: 'GitHub API',
    name: 'GitHub Zen API',
    url: 'https://api.github.com/zen',
    expectedStatus: 200,
    degradedThresholdMs: 700,
  },
  {
    label: 'HTTPBin 200',
    name: 'HTTPBin Health',
    url: 'https://httpbin.org/status/200',
    expectedStatus: 200,
    degradedThresholdMs: 800,
  },
  {
    label: 'Local Health',
    name: 'DevPulse Self Check',
    url: 'http://127.0.0.1:4000/api/health',
    expectedStatus: 200,
    degradedThresholdMs: 150,
  },
];

export function MonitorModal({ initialMonitor, onClose, onSave }: MonitorModalProps) {
  const isEditing = Boolean(initialMonitor);

  const [name, setName] = useState(initialMonitor?.name ?? '');
  const [url, setUrl] = useState(initialMonitor?.url ?? '');
  const [method, setMethod] = useState<HttpMethod>(initialMonitor?.method ?? 'GET');
  const [intervalSeconds, setIntervalSeconds] = useState(initialMonitor?.intervalSeconds ?? 30);
  const [timeoutMs, setTimeoutMs] = useState(initialMonitor?.timeoutMs ?? 5000);
  const [expectedStatus, setExpectedStatus] = useState(initialMonitor?.expectedStatus ?? 200);
  const [degradedThresholdMs, setDegradedThresholdMs] = useState(
    initialMonitor?.degradedThresholdMs ?? 800
  );
  const [failureThreshold, setFailureThreshold] = useState(initialMonitor?.failureThreshold ?? 2);
  const [webhookUrl, setWebhookUrl] = useState(initialMonitor?.webhookUrl ?? '');
  const [headersText, setHeadersText] = useState(
    initialMonitor && Object.keys(initialMonitor.headers).length > 0
      ? JSON.stringify(initialMonitor.headers, null, 2)
      : ''
  );
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initialMonitor));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setName(preset.name);
    setUrl(preset.url);
    setExpectedStatus(preset.expectedStatus);
    setDegradedThresholdMs(preset.degradedThresholdMs);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    let parsedHeaders: Record<string, string> = {};
    if (headersText.trim()) {
      try {
        const candidate = JSON.parse(headersText) as unknown;
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          setError('Custom headers must be a JSON object, e.g. {"Authorization": "Bearer ..."}');
          return;
        }
        for (const [k, v] of Object.entries(candidate)) {
          if (typeof v !== 'string') {
            setError(`Header "${k}" value must be a string`);
            return;
          }
          parsedHeaders[k] = v;
        }
      } catch {
        setError('Invalid JSON in Custom Headers');
        return;
      }
    }

    setSaving(true);
    try {
      await onSave(
        {
          name: name.trim(),
          url: url.trim(),
          method,
          intervalSeconds,
          timeoutMs,
          expectedStatus,
          degradedThresholdMs,
          failureThreshold,
          webhookUrl: webhookUrl.trim() ? webhookUrl.trim() : null,
          headers: parsedHeaders,
          enabled: initialMonitor ? initialMonitor.enabled : true,
        },
        initialMonitor?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save monitor');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#0e1117] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              {isEditing ? 'Edit Monitor' : 'Add HTTP Monitor'}
            </h2>
            <p className="text-xs text-zinc-400">
              Track response status, p95 latency, and outage webhooks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          {!isEditing && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-500">Quick fill:</span>
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-zinc-700 hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">Monitor Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Auth Service API"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">Endpoint URL</label>
              <div className="flex gap-2">
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as HttpMethod)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="GET">GET</option>
                  <option value="HEAD">HEAD</option>
                  <option value="POST">POST</option>
                </select>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://api.example.com/health"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Check Interval (sec)
              </label>
              <select
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              >
                <option value={10}>10s (Fast)</option>
                <option value={30}>30s (Default)</option>
                <option value={60}>60s (1 min)</option>
                <option value={300}>300s (5 min)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Expected HTTP Status
              </label>
              <input
                type="number"
                min={100}
                max={599}
                value={expectedStatus}
                onChange={(e) => setExpectedStatus(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Alert Webhook URL <span className="text-zinc-500">(optional: Discord, Slack, JSON)</span>
              </label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-medium text-zinc-400 transition hover:text-zinc-200"
          >
            {showAdvanced ? 'Hide thresholds & headers' : 'Configure thresholds & custom headers'}
          </button>

          {showAdvanced && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Degraded (ms)</label>
                <input
                  type="number"
                  min={50}
                  max={30000}
                  value={degradedThresholdMs}
                  onChange={(e) => setDegradedThresholdMs(Number(e.target.value))}
                  className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Timeout (ms)</label>
                <input
                  type="number"
                  min={200}
                  max={30000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Fail Threshold</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={failureThreshold}
                  onChange={(e) => setFailureThreshold(Number(e.target.value))}
                  className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Custom Headers (JSON)
                </label>
                <textarea
                  rows={2}
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  placeholder='{"x-api-key": "secret"}'
                  className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
