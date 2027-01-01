export type MonitorStatus = 'UNKNOWN' | 'UP' | 'DEGRADED' | 'DOWN';
export type HttpMethod = 'GET' | 'HEAD' | 'POST';
export type IncidentStatus = 'OPEN' | 'RESOLVED';
export type AlertEventType = 'INCIDENT_OPENED' | 'INCIDENT_RESOLVED' | 'TEST';

export interface Monitor {
  id: string;
  name: string;
  url: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatus: number;
  degradedThresholdMs: number;
  failureThreshold: number;
  webhookUrl: string | null;
  headers: Record<string, string>;
  enabled: boolean;
  status: MonitorStatus;
  consecutiveFailures: number;
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonitorInput {
  name: string;
  url: string;
  method?: HttpMethod;
  intervalSeconds?: number;
  timeoutMs?: number;
  expectedStatus?: number;
  degradedThresholdMs?: number;
  failureThreshold?: number;
  webhookUrl?: string | null;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export interface UpdateMonitorInput {
  name?: string;
  url?: string;
  method?: HttpMethod;
  intervalSeconds?: number;
  timeoutMs?: number;
  expectedStatus?: number;
  degradedThresholdMs?: number;
  failureThreshold?: number;
  webhookUrl?: string | null;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export interface CheckResult {
  id: number;
  monitorId: string;
  statusCode: number | null;
  latencyMs: number;
  ok: boolean;
  status: Exclude<MonitorStatus, 'UNKNOWN'>;
  errorMessage: string | null;
  checkedAt: string;
}

export interface Incident {
  id: string;
  monitorId: string;
  monitorName?: string;
  monitorUrl?: string;
  status: IncidentStatus;
  reason: string;
  startedAt: string;
  resolvedAt: string | null;
  durationMs: number | null;
}

export interface AlertDelivery {
  id: number;
  incidentId: string | null;
  monitorId: string;
  eventType: AlertEventType;
  webhookUrl: string;
  success: boolean;
  statusCode: number | null;
  errorMessage: string | null;
  deliveredAt: string;
}

export interface MonitorMetrics {
  monitorId: string;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  uptimePercent: number;
  avgLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  latestStatus: MonitorStatus;
}

export interface DashboardSummary {
  totalMonitors: number;
  enabledMonitors: number;
  upCount: number;
  degradedCount: number;
  downCount: number;
  unknownCount: number;
  openIncidents: number;
  overallUptimePercent: number;
  avgP95LatencyMs: number | null;
}

export type PulseEvent =
  | { type: 'check.completed'; payload: { monitor: Monitor; check: CheckResult } }
  | { type: 'incident.opened'; payload: { incident: Incident } }
  | { type: 'incident.resolved'; payload: { incident: Incident } }
  | { type: 'alert.delivered'; payload: { delivery: AlertDelivery } }
  | { type: 'monitor.created'; payload: { monitor: Monitor } }
  | { type: 'monitor.updated'; payload: { monitor: Monitor } }
  | { type: 'monitor.deleted'; payload: { monitorId: string } };
