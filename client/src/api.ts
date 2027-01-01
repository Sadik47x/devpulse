import type {
  AlertDelivery,
  CheckResult,
  DashboardSummary,
  Incident,
  Monitor,
  MonitorDetail,
  MonitorFormPayload,
  MonitorListItem,
  MonitorMetrics,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export const api = {
  getSummary(): Promise<DashboardSummary> {
    return request<DashboardSummary>('/api/summary');
  },

  async listMonitors(): Promise<MonitorListItem[]> {
    const res = await request<{ monitors: MonitorListItem[] }>('/api/monitors');
    return res.monitors;
  },

  getMonitorDetail(id: string): Promise<MonitorDetail> {
    return request<MonitorDetail>(`/api/monitors/${id}`);
  },

  async createMonitor(payload: MonitorFormPayload): Promise<Monitor> {
    const res = await request<{ monitor: Monitor }>('/api/monitors', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.monitor;
  },

  async updateMonitor(id: string, payload: Partial<MonitorFormPayload>): Promise<Monitor> {
    const res = await request<{ monitor: Monitor }>(`/api/monitors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.monitor;
  },

  deleteMonitor(id: string): Promise<void> {
    return request<void>(`/api/monitors/${id}`, { method: 'DELETE' });
  },

  triggerCheck(
    id: string
  ): Promise<{ monitor: Monitor; check: CheckResult; metrics: MonitorMetrics }> {
    return request(`/api/monitors/${id}/check`, { method: 'POST' });
  },

  testAlert(id: string): Promise<{ delivery: AlertDelivery }> {
    return request(`/api/monitors/${id}/test-alert`, { method: 'POST' });
  },

  async listIncidents(status?: 'OPEN' | 'RESOLVED'): Promise<Incident[]> {
    const query = status ? `?status=${status}` : '';
    const res = await request<{ incidents: Incident[] }>(`/api/incidents${query}`);
    return res.incidents;
  },

  seedDemo(): Promise<{ seeded: number }> {
    return request<{ seeded: number }>('/api/demo/seed', { method: 'POST' });
  },
};
