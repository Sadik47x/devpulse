import type { Monitor, MonitorStatus } from '../types.js';
import { validateHttpUrl } from './urlValidator.js';

export interface HttpCheckOutcome {
  statusCode: number | null;
  latencyMs: number;
  ok: boolean;
  status: Exclude<MonitorStatus, 'UNKNOWN'>;
  errorMessage: string | null;
  checkedAt: string;
}

export async function executeHttpCheck(
  monitor: Monitor,
  options: { blockPrivateIps?: boolean } = {}
): Promise<HttpCheckOutcome> {
  const checkedAt = new Date().toISOString();
  const urlCheck = validateHttpUrl(monitor.url, { blockPrivateIps: options.blockPrivateIps });

  if (!urlCheck.valid) {
    return {
      statusCode: null,
      latencyMs: 0,
      ok: false,
      status: 'DOWN',
      errorMessage: urlCheck.error ?? 'Invalid monitor URL',
      checkedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), monitor.timeoutMs);
  const start = performance.now();

  try {
    const response = await fetch(monitor.url, {
      method: monitor.method,
      headers: {
        'user-agent': 'DevPulse-Monitor/0.1',
        ...monitor.headers,
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    // Drain body cleanly so underlying sockets can be reused or closed promptly.
    await response.body?.cancel().catch(() => undefined);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));

    if (response.status !== monitor.expectedStatus) {
      return {
        statusCode: response.status,
        latencyMs,
        ok: false,
        status: 'DOWN',
        errorMessage: `Expected HTTP ${monitor.expectedStatus}, got ${response.status}`,
        checkedAt,
      };
    }

    const status: Exclude<MonitorStatus, 'UNKNOWN'> =
      latencyMs > monitor.degradedThresholdMs ? 'DEGRADED' : 'UP';

    return {
      statusCode: response.status,
      latencyMs,
      ok: true,
      status,
      errorMessage: null,
      checkedAt,
    };
  } catch (error) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const message =
      error instanceof Error
        ? error.name === 'AbortError'
          ? `Request timed out after ${monitor.timeoutMs}ms`
          : error.message
        : 'Unknown network error';

    return {
      statusCode: null,
      latencyMs,
      ok: false,
      status: 'DOWN',
      errorMessage: message,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
