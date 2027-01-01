import crypto from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type {
  AlertDelivery,
  AlertEventType,
  CheckResult,
  CreateMonitorInput,
  HttpMethod,
  Incident,
  IncidentStatus,
  Monitor,
  MonitorStatus,
  UpdateMonitorInput,
} from '../types.js';

interface MonitorRow {
  id: string;
  name: string;
  url: string;
  method: string;
  interval_seconds: number;
  timeout_ms: number;
  expected_status: number;
  degraded_threshold_ms: number;
  failure_threshold: number;
  webhook_url: string | null;
  headers_json: string;
  enabled: number;
  status: string;
  consecutive_failures: number;
  last_checked_at: string | null;
  last_latency_ms: number | null;
  created_at: string;
  updated_at: string;
}

interface CheckRow {
  id: number;
  monitor_id: string;
  status_code: number | null;
  latency_ms: number;
  ok: number;
  status: string;
  error_message: string | null;
  checked_at: string;
}

interface IncidentRow {
  id: string;
  monitor_id: string;
  monitor_name?: string;
  monitor_url?: string;
  status: string;
  reason: string;
  started_at: string;
  resolved_at: string | null;
  duration_ms: number | null;
}

interface AlertRow {
  id: number;
  incident_id: string | null;
  monitor_id: string;
  event_type: string;
  webhook_url: string;
  success: number;
  status_code: number | null;
  error_message: string | null;
  delivered_at: string;
}

function safeParseHeaders(headersJson: string): Record<string, string> {
  try {
    const parsed = JSON.parse(headersJson) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') result[k] = v;
      }
      return result;
    }
  } catch {
    // Ignore malformed JSON in storage and fall back to empty headers.
  }
  return {};
}

function mapMonitor(row: MonitorRow): Monitor {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    method: row.method as HttpMethod,
    intervalSeconds: row.interval_seconds,
    timeoutMs: row.timeout_ms,
    expectedStatus: row.expected_status,
    degradedThresholdMs: row.degraded_threshold_ms,
    failureThreshold: row.failure_threshold,
    webhookUrl: row.webhook_url,
    headers: safeParseHeaders(row.headers_json),
    enabled: row.enabled === 1,
    status: row.status as MonitorStatus,
    consecutiveFailures: row.consecutive_failures,
    lastCheckedAt: row.last_checked_at,
    lastLatencyMs: row.last_latency_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCheck(row: CheckRow): CheckResult {
  return {
    id: Number(row.id),
    monitorId: row.monitor_id,
    statusCode: row.status_code,
    latencyMs: row.latency_ms,
    ok: row.ok === 1,
    status: row.status as Exclude<MonitorStatus, 'UNKNOWN'>,
    errorMessage: row.error_message,
    checkedAt: row.checked_at,
  };
}

function mapIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    ...(row.monitor_name !== undefined ? { monitorName: row.monitor_name } : {}),
    ...(row.monitor_url !== undefined ? { monitorUrl: row.monitor_url } : {}),
    status: row.status as IncidentStatus,
    reason: row.reason,
    startedAt: row.started_at,
    resolvedAt: row.resolved_at,
    durationMs: row.duration_ms,
  };
}

function mapAlert(row: AlertRow): AlertDelivery {
  return {
    id: Number(row.id),
    incidentId: row.incident_id,
    monitorId: row.monitor_id,
    eventType: row.event_type as AlertEventType,
    webhookUrl: row.webhook_url,
    success: row.success === 1,
    statusCode: row.status_code,
    errorMessage: row.error_message,
    deliveredAt: row.delivered_at,
  };
}

export class MonitorRepository {
  constructor(private readonly db: DatabaseSync) {}

  listMonitors(): Monitor[] {
    const rows = this.db
      .prepare('SELECT * FROM monitors ORDER BY created_at DESC, name ASC')
      .all() as unknown as MonitorRow[];
    return rows.map(mapMonitor);
  }

  listDueMonitors(nowMs: number = Date.now()): Monitor[] {
    const rows = this.db
      .prepare('SELECT * FROM monitors WHERE enabled = 1 ORDER BY last_checked_at ASC')
      .all() as unknown as MonitorRow[];

    return rows.map(mapMonitor).filter((monitor) => {
      if (!monitor.lastCheckedAt) return true;
      const lastMs = Date.parse(monitor.lastCheckedAt);
      if (Number.isNaN(lastMs)) return true;
      return nowMs - lastMs >= monitor.intervalSeconds * 1000;
    });
  }

  getMonitorById(id: string): Monitor | null {
    const row = this.db
      .prepare('SELECT * FROM monitors WHERE id = ?')
      .get(id) as unknown as MonitorRow | undefined;
    return row ? mapMonitor(row) : null;
  }

  createMonitor(input: CreateMonitorInput): Monitor {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const method = input.method ?? 'GET';
    const intervalSeconds = input.intervalSeconds ?? 30;
    const timeoutMs = input.timeoutMs ?? 5000;
    const expectedStatus = input.expectedStatus ?? 200;
    const degradedThresholdMs = input.degradedThresholdMs ?? 800;
    const failureThreshold = input.failureThreshold ?? 2;
    const webhookUrl = input.webhookUrl ?? null;
    const headersJson = JSON.stringify(input.headers ?? {});
    const enabled = input.enabled ?? true;

    this.db
      .prepare(
        `INSERT INTO monitors (
          id, name, url, method, interval_seconds, timeout_ms,
          expected_status, degraded_threshold_ms, failure_threshold,
          webhook_url, headers_json, enabled, status,
          consecutive_failures, last_checked_at, last_latency_ms,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNKNOWN', 0, NULL, NULL, ?, ?)`
      )
      .run(
        id,
        input.name,
        input.url,
        method,
        intervalSeconds,
        timeoutMs,
        expectedStatus,
        degradedThresholdMs,
        failureThreshold,
        webhookUrl,
        headersJson,
        enabled ? 1 : 0,
        now,
        now
      );

    return this.getMonitorById(id)!;
  }

  updateMonitor(id: string, input: UpdateMonitorInput): Monitor | null {
    const existing = this.getMonitorById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const assignments: string[] = ['updated_at = ?'];
    const params: SQLInputValue[] = [now];

    if (input.name !== undefined) {
      assignments.push('name = ?');
      params.push(input.name);
    }
    if (input.url !== undefined) {
      assignments.push('url = ?');
      params.push(input.url);
    }
    if (input.method !== undefined) {
      assignments.push('method = ?');
      params.push(input.method);
    }
    if (input.intervalSeconds !== undefined) {
      assignments.push('interval_seconds = ?');
      params.push(input.intervalSeconds);
    }
    if (input.timeoutMs !== undefined) {
      assignments.push('timeout_ms = ?');
      params.push(input.timeoutMs);
    }
    if (input.expectedStatus !== undefined) {
      assignments.push('expected_status = ?');
      params.push(input.expectedStatus);
    }
    if (input.degradedThresholdMs !== undefined) {
      assignments.push('degraded_threshold_ms = ?');
      params.push(input.degradedThresholdMs);
    }
    if (input.failureThreshold !== undefined) {
      assignments.push('failure_threshold = ?');
      params.push(input.failureThreshold);
    }
    if (input.webhookUrl !== undefined) {
      assignments.push('webhook_url = ?');
      params.push(input.webhookUrl);
    }
    if (input.headers !== undefined) {
      assignments.push('headers_json = ?');
      params.push(JSON.stringify(input.headers));
    }
    if (input.enabled !== undefined) {
      assignments.push('enabled = ?');
      params.push(input.enabled ? 1 : 0);
    }

    params.push(id);
    this.db
      .prepare(`UPDATE monitors SET ${assignments.join(', ')} WHERE id = ?`)
      .run(...params);

    return this.getMonitorById(id);
  }

  deleteMonitor(id: string): boolean {
    const result = this.db.prepare('DELETE FROM monitors WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  recordCheck(params: {
    monitorId: string;
    statusCode: number | null;
    latencyMs: number;
    ok: boolean;
    status: Exclude<MonitorStatus, 'UNKNOWN'>;
    errorMessage: string | null;
    checkedAt: string;
    consecutiveFailures: number;
  }): { check: CheckResult; monitor: Monitor } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insertResult = this.db
        .prepare(
          `INSERT INTO check_results (
            monitor_id, status_code, latency_ms, ok, status, error_message, checked_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          params.monitorId,
          params.statusCode,
          params.latencyMs,
          params.ok ? 1 : 0,
          params.status,
          params.errorMessage,
          params.checkedAt
        );

      this.db
        .prepare(
          `UPDATE monitors
           SET status = ?, consecutive_failures = ?, last_checked_at = ?, last_latency_ms = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          params.status,
          params.consecutiveFailures,
          params.checkedAt,
          params.latencyMs,
          params.checkedAt,
          params.monitorId
        );

      this.db.exec('COMMIT');

      const checkRow = this.db
        .prepare('SELECT * FROM check_results WHERE id = ?')
        .get(Number(insertResult.lastInsertRowid)) as unknown as CheckRow;
      const monitor = this.getMonitorById(params.monitorId)!;

      return { check: mapCheck(checkRow), monitor };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listChecks(monitorId: string, limit = 100): CheckResult[] {
    const safeLimit = Math.max(1, Math.min(limit, 1000));
    const rows = this.db
      .prepare(
        `SELECT * FROM check_results
         WHERE monitor_id = ?
         ORDER BY checked_at DESC, id DESC
         LIMIT ?`
      )
      .all(monitorId, safeLimit) as unknown as CheckRow[];
    return rows.map(mapCheck);
  }

  getOpenIncident(monitorId: string): Incident | null {
    const row = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         WHERE i.monitor_id = ? AND i.status = 'OPEN'
         ORDER BY i.started_at DESC
         LIMIT 1`
      )
      .get(monitorId) as unknown as IncidentRow | undefined;
    return row ? mapIncident(row) : null;
  }

  openIncident(monitorId: string, reason: string, startedAt: string): Incident {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO incidents (id, monitor_id, status, reason, started_at, resolved_at, duration_ms)
         VALUES (?, ?, 'OPEN', ?, ?, NULL, NULL)`
      )
      .run(id, monitorId, reason, startedAt);

    const row = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         WHERE i.id = ?`
      )
      .get(id) as unknown as IncidentRow;
    return mapIncident(row);
  }

  resolveIncident(incidentId: string, resolvedAt: string): Incident | null {
    const existing = this.db
      .prepare('SELECT * FROM incidents WHERE id = ?')
      .get(incidentId) as unknown as IncidentRow | undefined;
    if (!existing) return null;

    const startMs = Date.parse(existing.started_at);
    const endMs = Date.parse(resolvedAt);
    const durationMs =
      Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;

    this.db
      .prepare(
        `UPDATE incidents
         SET status = 'RESOLVED', resolved_at = ?, duration_ms = ?
         WHERE id = ?`
      )
      .run(resolvedAt, durationMs, incidentId);

    const updated = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         WHERE i.id = ?`
      )
      .get(incidentId) as unknown as IncidentRow;
    return mapIncident(updated);
  }

  listIncidents(options: { monitorId?: string; status?: IncidentStatus; limit?: number } = {}): Incident[] {
    const conditions: string[] = [];
    const params: SQLInputValue[] = [];

    if (options.monitorId) {
      conditions.push('i.monitor_id = ?');
      params.push(options.monitorId);
    }
    if (options.status) {
      conditions.push('i.status = ?');
      params.push(options.status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const safeLimit = Math.max(1, Math.min(options.limit ?? 100, 500));
    params.push(safeLimit);

    const rows = this.db
      .prepare(
        `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url
         FROM incidents i
         JOIN monitors m ON m.id = i.monitor_id
         ${whereClause}
         ORDER BY i.started_at DESC
         LIMIT ?`
      )
      .all(...params) as unknown as IncidentRow[];
    return rows.map(mapIncident);
  }

  recordAlertDelivery(params: {
    incidentId: string | null;
    monitorId: string;
    eventType: AlertEventType;
    webhookUrl: string;
    success: boolean;
    statusCode: number | null;
    errorMessage: string | null;
    deliveredAt: string;
  }): AlertDelivery {
    const result = this.db
      .prepare(
        `INSERT INTO alert_deliveries (
          incident_id, monitor_id, event_type, webhook_url, success, status_code, error_message, delivered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.incidentId,
        params.monitorId,
        params.eventType,
        params.webhookUrl,
        params.success ? 1 : 0,
        params.statusCode,
        params.errorMessage,
        params.deliveredAt
      );

    const row = this.db
      .prepare('SELECT * FROM alert_deliveries WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as unknown as AlertRow;
    return mapAlert(row);
  }

  listAlertDeliveries(monitorId?: string, limit = 50): AlertDelivery[] {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const rows = monitorId
      ? (this.db
          .prepare(
            `SELECT * FROM alert_deliveries
             WHERE monitor_id = ?
             ORDER BY delivered_at DESC, id DESC
             LIMIT ?`
          )
          .all(monitorId, safeLimit) as unknown as AlertRow[])
      : (this.db
          .prepare(
            `SELECT * FROM alert_deliveries
             ORDER BY delivered_at DESC, id DESC
             LIMIT ?`
          )
          .all(safeLimit) as unknown as AlertRow[]);

    return rows.map(mapAlert);
  }
}
