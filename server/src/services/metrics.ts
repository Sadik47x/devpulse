import type { CheckResult, DashboardSummary, Monitor, MonitorMetrics } from '../types.js';

/**
 * Computes linear-interpolated percentile (e.g. p=50, 95, 99) over a sorted numeric array.
 */
export function calculatePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0]!;

  const clamped = Math.min(100, Math.max(0, percentile));
  const index = (clamped / 100) * (sortedValues.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const lowerVal = sortedValues[lower]!;
  const upperVal = sortedValues[upper]!;

  if (lower === upper) return lowerVal;
  const weight = index - lower;
  return Math.round(lowerVal + (upperVal - lowerVal) * weight);
}

export function computeMonitorMetrics(monitor: Monitor, checks: CheckResult[]): MonitorMetrics {
  const totalChecks = checks.length;
  const successfulChecks = checks.filter((c) => c.ok).length;
  const failedChecks = totalChecks - successfulChecks;
  const uptimePercent =
    totalChecks === 0 ? 100 : Number(((successfulChecks / totalChecks) * 100).toFixed(2));

  // Calculate latency distribution across checks that received a valid response or completed measurement.
  const latencies = checks
    .filter((c) => c.ok)
    .map((c) => c.latencyMs)
    .sort((a, b) => a - b);

  if (latencies.length === 0) {
    return {
      monitorId: monitor.id,
      totalChecks,
      successfulChecks,
      failedChecks,
      uptimePercent,
      avgLatencyMs: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      p50LatencyMs: null,
      p95LatencyMs: null,
      p99LatencyMs: null,
      latestStatus: monitor.status,
    };
  }

  const sum = latencies.reduce((acc, value) => acc + value, 0);
  return {
    monitorId: monitor.id,
    totalChecks,
    successfulChecks,
    failedChecks,
    uptimePercent,
    avgLatencyMs: Math.round(sum / latencies.length),
    minLatencyMs: latencies[0]!,
    maxLatencyMs: latencies[latencies.length - 1]!,
    p50LatencyMs: calculatePercentile(latencies, 50),
    p95LatencyMs: calculatePercentile(latencies, 95),
    p99LatencyMs: calculatePercentile(latencies, 99),
    latestStatus: monitor.status,
  };
}

export function computeDashboardSummary(
  monitors: Monitor[],
  metricsByMonitor: Map<string, MonitorMetrics>,
  openIncidentsCount: number
): DashboardSummary {
  let upCount = 0;
  let degradedCount = 0;
  let downCount = 0;
  let unknownCount = 0;
  let enabledMonitors = 0;

  let totalChecks = 0;
  let successfulChecks = 0;
  const p95Values: number[] = [];

  for (const monitor of monitors) {
    if (monitor.enabled) enabledMonitors += 1;

    switch (monitor.status) {
      case 'UP':
        upCount += 1;
        break;
      case 'DEGRADED':
        degradedCount += 1;
        break;
      case 'DOWN':
        downCount += 1;
        break;
      default:
        unknownCount += 1;
        break;
    }

    const metrics = metricsByMonitor.get(monitor.id);
    if (metrics) {
      totalChecks += metrics.totalChecks;
      successfulChecks += metrics.successfulChecks;
      if (metrics.p95LatencyMs !== null) {
        p95Values.push(metrics.p95LatencyMs);
      }
    }
  }

  const overallUptimePercent =
    totalChecks === 0 ? 100 : Number(((successfulChecks / totalChecks) * 100).toFixed(2));
  const avgP95LatencyMs =
    p95Values.length === 0
      ? null
      : Math.round(p95Values.reduce((acc, v) => acc + v, 0) / p95Values.length);

  return {
    totalMonitors: monitors.length,
    enabledMonitors,
    upCount,
    degradedCount,
    downCount,
    unknownCount,
    openIncidents: openIncidentsCount,
    overallUptimePercent,
    avgP95LatencyMs,
  };
}
