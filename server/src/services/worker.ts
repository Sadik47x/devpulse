import type { MonitorRepository } from '../db/repository.js';
import type { CheckResult, Monitor } from '../types.js';
import type { AlertDispatcher } from './alerts.js';
import { executeHttpCheck } from './checker.js';
import type { PulseEventBus } from './events.js';

export interface RunCheckResult {
  monitor: Monitor;
  check: CheckResult;
}

export class MonitorWorker {
  private readonly inFlight = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private isTickRunning = false;

  constructor(
    private readonly repo: MonitorRepository,
    private readonly alerts: AlertDispatcher,
    private readonly events: PulseEventBus,
    private readonly options: {
      pollTickMs: number;
      maxConcurrentChecks: number;
      blockPrivateIps?: boolean;
    }
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.pollTickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.isTickRunning) return;
    this.isTickRunning = true;

    try {
      const dueMonitors = this.repo
        .listDueMonitors(Date.now())
        .filter((monitor) => !this.inFlight.has(monitor.id));

      if (dueMonitors.length === 0) return;

      const concurrency = Math.max(1, this.options.maxConcurrentChecks);
      let cursor = 0;

      const runNext = async (): Promise<void> => {
        while (cursor < dueMonitors.length) {
          const monitor = dueMonitors[cursor++];
          if (!monitor) break;
          await this.runCheck(monitor.id).catch((err) => {
            console.error(`[worker] Check failed for monitor ${monitor.id}:`, err);
          });
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, dueMonitors.length) }, () => runNext())
      );
    } finally {
      this.isTickRunning = false;
    }
  }

  async runCheck(monitorId: string): Promise<RunCheckResult | null> {
    if (this.inFlight.has(monitorId)) {
      return null;
    }

    const monitor = this.repo.getMonitorById(monitorId);
    if (!monitor) return null;

    this.inFlight.add(monitorId);
    try {
      const outcome = await executeHttpCheck(monitor, {
        blockPrivateIps: this.options.blockPrivateIps,
      });

      const nextConsecutiveFailures = outcome.ok ? 0 : monitor.consecutiveFailures + 1;
      const { check, monitor: updatedMonitor } = this.repo.recordCheck({
        monitorId: monitor.id,
        statusCode: outcome.statusCode,
        latencyMs: outcome.latencyMs,
        ok: outcome.ok,
        status: outcome.status,
        errorMessage: outcome.errorMessage,
        checkedAt: outcome.checkedAt,
        consecutiveFailures: nextConsecutiveFailures,
      });

      this.events.emit({
        type: 'check.completed',
        payload: { monitor: updatedMonitor, check },
      });

      await this.reconcileIncidentState(updatedMonitor, check);

      return { monitor: updatedMonitor, check };
    } finally {
      this.inFlight.delete(monitorId);
    }
  }

  private async reconcileIncidentState(monitor: Monitor, check: CheckResult): Promise<void> {
    const openIncident = this.repo.getOpenIncident(monitor.id);

    if (!check.ok) {
      if (!openIncident && monitor.consecutiveFailures >= monitor.failureThreshold) {
        const reason = check.errorMessage ?? `HTTP check failed (${check.statusCode ?? 'no response'})`;
        const incident = this.repo.openIncident(monitor.id, reason, check.checkedAt);
        this.events.emit({ type: 'incident.opened', payload: { incident } });
        await this.alerts.sendIncidentAlert(monitor, incident, 'INCIDENT_OPENED');
      }
      return;
    }

    if (openIncident) {
      const resolved = this.repo.resolveIncident(openIncident.id, check.checkedAt);
      if (resolved) {
        this.events.emit({ type: 'incident.resolved', payload: { incident: resolved } });
        await this.alerts.sendIncidentAlert(monitor, resolved, 'INCIDENT_RESOLVED');
      }
    }
  }
}
