import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePercentile,
  computeDashboardSummary,
  computeMonitorMetrics,
} from '../src/services/metrics.js';
import { validateHttpUrl } from '../src/services/urlValidator.js';
import type { CheckResult, Monitor, MonitorMetrics } from '../src/types.js';

function makeMonitor(overrides: Partial<Monitor> = {}): Monitor {
  const now = '2027-01-01T00:00:00.000Z';
  return {
    id: 'mon-1',
    name: 'Test API',
    url: 'https://example.com/health',
    method: 'GET',
    intervalSeconds: 30,
    timeoutMs: 5000,
    expectedStatus: 200,
    degradedThresholdMs: 500,
    failureThreshold: 2,
    webhookUrl: null,
    headers: {},
    enabled: true,
    status: 'UP',
    consecutiveFailures: 0,
    lastCheckedAt: now,
    lastLatencyMs: 120,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('calculatePercentile handles empty, single, and multi-value arrays', () => {
  assert.equal(calculatePercentile([], 95), null);
  assert.equal(calculatePercentile([42], 95), 42);
  assert.equal(calculatePercentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(calculatePercentile([100, 120, 150, 200, 500], 95), 440);
});

test('computeMonitorMetrics calculates uptime and latency percentiles accurately', () => {
  const monitor = makeMonitor();
  const checks: CheckResult[] = [
    {
      id: 1,
      monitorId: 'mon-1',
      statusCode: 200,
      latencyMs: 100,
      ok: true,
      status: 'UP',
      errorMessage: null,
      checkedAt: '2027-01-01T00:01:00.000Z',
    },
    {
      id: 2,
      monitorId: 'mon-1',
      statusCode: 500,
      latencyMs: 45,
      ok: false,
      status: 'DOWN',
      errorMessage: 'Expected HTTP 200, got 500',
      checkedAt: '2027-01-01T00:02:00.000Z',
    },
    {
      id: 3,
      monitorId: 'mon-1',
      statusCode: 200,
      latencyMs: 200,
      ok: true,
      status: 'UP',
      errorMessage: null,
      checkedAt: '2027-01-01T00:03:00.000Z',
    },
    {
      id: 4,
      monitorId: 'mon-1',
      statusCode: 200,
      latencyMs: 400,
      ok: true,
      status: 'UP',
      errorMessage: null,
      checkedAt: '2027-01-01T00:04:00.000Z',
    },
  ];

  const metrics = computeMonitorMetrics(monitor, checks);
  assert.equal(metrics.totalChecks, 4);
  assert.equal(metrics.successfulChecks, 3);
  assert.equal(metrics.failedChecks, 1);
  assert.equal(metrics.uptimePercent, 75);
  assert.equal(metrics.minLatencyMs, 100);
  assert.equal(metrics.maxLatencyMs, 400);
  assert.equal(metrics.avgLatencyMs, 233);
  assert.equal(metrics.p50LatencyMs, 200);
  assert.equal(metrics.p95LatencyMs, 380);
});

test('computeDashboardSummary aggregates status counts and overall uptime', () => {
  const m1 = makeMonitor({ id: 'm1', status: 'UP', enabled: true });
  const m2 = makeMonitor({ id: 'm2', status: 'DOWN', enabled: true });
  const m3 = makeMonitor({ id: 'm3', status: 'DEGRADED', enabled: false });

  const metricsMap = new Map<string, MonitorMetrics>([
    [
      'm1',
      {
        monitorId: 'm1',
        totalChecks: 10,
        successfulChecks: 10,
        failedChecks: 0,
        uptimePercent: 100,
        avgLatencyMs: 90,
        minLatencyMs: 70,
        maxLatencyMs: 120,
        p50LatencyMs: 90,
        p95LatencyMs: 115,
        p99LatencyMs: 119,
        latestStatus: 'UP',
      },
    ],
    [
      'm2',
      {
        monitorId: 'm2',
        totalChecks: 10,
        successfulChecks: 6,
        failedChecks: 4,
        uptimePercent: 60,
        avgLatencyMs: 200,
        minLatencyMs: 150,
        maxLatencyMs: 300,
        p50LatencyMs: 190,
        p95LatencyMs: 285,
        p99LatencyMs: 297,
        latestStatus: 'DOWN',
      },
    ],
  ]);

  const summary = computeDashboardSummary([m1, m2, m3], metricsMap, 1);
  assert.equal(summary.totalMonitors, 3);
  assert.equal(summary.enabledMonitors, 2);
  assert.equal(summary.upCount, 1);
  assert.equal(summary.downCount, 1);
  assert.equal(summary.degradedCount, 1);
  assert.equal(summary.openIncidents, 1);
  assert.equal(summary.overallUptimePercent, 80);
  assert.equal(summary.avgP95LatencyMs, 200);
});

test('validateHttpUrl enforces http/https and optional private IP blocking', () => {
  assert.equal(validateHttpUrl('https://api.github.com/zen').valid, true);
  assert.equal(validateHttpUrl('ftp://example.com/file').valid, false);
  assert.equal(validateHttpUrl('not-a-url').valid, false);

  assert.equal(validateHttpUrl('http://localhost:3000/health', { blockPrivateIps: false }).valid, true);
  assert.equal(validateHttpUrl('http://localhost:3000/health', { blockPrivateIps: true }).valid, false);
  assert.equal(validateHttpUrl('http://127.0.0.1:8080', { blockPrivateIps: true }).valid, false);
  assert.equal(validateHttpUrl('http://169.254.169.254/latest', { blockPrivateIps: true }).valid, false);
  assert.equal(validateHttpUrl('https://1.1.1.1/dns-query', { blockPrivateIps: true }).valid, true);
});
