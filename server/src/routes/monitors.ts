import { Router } from 'express';
import { z } from 'zod';
import type { MonitorRepository } from '../db/repository.js';
import { seedDemoData } from '../db/seed.js';
import type { AlertDispatcher } from '../services/alerts.js';
import type { PulseEventBus } from '../services/events.js';
import { computeDashboardSummary, computeMonitorMetrics } from '../services/metrics.js';
import { validateHttpUrl } from '../services/urlValidator.js';
import type { MonitorWorker } from '../services/worker.js';
import type { MonitorMetrics } from '../types.js';

const createMonitorSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  url: z.string().trim().min(1, 'URL is required').max(2048),
  method: z.enum(['GET', 'HEAD', 'POST']).optional(),
  intervalSeconds: z.number().int().min(5).max(86400).optional(),
  timeoutMs: z.number().int().min(200).max(30000).optional(),
  expectedStatus: z.number().int().min(100).max(599).optional(),
  degradedThresholdMs: z.number().int().min(50).max(30000).optional(),
  failureThreshold: z.number().int().min(1).max(20).optional(),
  webhookUrl: z.string().trim().max(2048).nullable().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().optional(),
});

const updateMonitorSchema = createMonitorSchema.partial();

export function createMonitorsRouter(deps: {
  repo: MonitorRepository;
  worker: MonitorWorker;
  alerts: AlertDispatcher;
  events: PulseEventBus;
  blockPrivateIps: boolean;
}): Router {
  const router = Router();
  const { repo, worker, alerts, events, blockPrivateIps } = deps;

  router.get('/summary', (_req, res) => {
    const monitors = repo.listMonitors();
    const metricsMap = new Map<string, MonitorMetrics>();
    for (const monitor of monitors) {
      const checks = repo.listChecks(monitor.id, 200);
      metricsMap.set(monitor.id, computeMonitorMetrics(monitor, checks));
    }
    const openIncidents = repo.listIncidents({ status: 'OPEN', limit: 500 }).length;
    res.json(computeDashboardSummary(monitors, metricsMap, openIncidents));
  });

  router.post('/demo/seed', (_req, res) => {
    const seeded = seedDemoData(repo);
    if (seeded > 0) {
      for (const monitor of repo.listMonitors()) {
        events.emit({ type: 'monitor.created', payload: { monitor } });
      }
    }
    res.status(seeded > 0 ? 201 : 200).json({ seeded });
  });

  router.get('/monitors', (_req, res) => {
    const monitors = repo.listMonitors();
    const items = monitors.map((monitor) => {
      const checks = repo.listChecks(monitor.id, 100);
      const metrics = computeMonitorMetrics(monitor, checks);
      return {
        ...monitor,
        metrics,
        recentChecks: checks.slice(0, 20),
      };
    });
    res.json({ monitors: items });
  });

  router.post('/monitors', (req, res) => {
    const parsed = createMonitorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const data = parsed.data;
    const urlCheck = validateHttpUrl(data.url, { blockPrivateIps });
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      res.status(400).json({ error: urlCheck.error ?? 'Invalid monitor URL' });
      return;
    }

    let normalizedWebhookUrl: string | null = null;
    if (data.webhookUrl) {
      const webhookCheck = validateHttpUrl(data.webhookUrl, { blockPrivateIps });
      if (!webhookCheck.valid || !webhookCheck.normalizedUrl) {
        res.status(400).json({ error: `Invalid webhookUrl: ${webhookCheck.error}` });
        return;
      }
      normalizedWebhookUrl = webhookCheck.normalizedUrl;
    }

    const monitor = repo.createMonitor({
      ...data,
      url: urlCheck.normalizedUrl,
      webhookUrl: normalizedWebhookUrl,
    });
    events.emit({ type: 'monitor.created', payload: { monitor } });

    res.status(201).json({ monitor });
  });

  router.get('/monitors/:id', (req, res) => {
    const id = String(req.params.id);
    const monitor = repo.getMonitorById(id);
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const checks = repo.listChecks(monitor.id, 200);
    const metrics = computeMonitorMetrics(monitor, checks);
    const incidents = repo.listIncidents({ monitorId: monitor.id, limit: 50 });
    const alertDeliveries = repo.listAlertDeliveries(monitor.id, 50);

    res.json({
      monitor,
      metrics,
      checks,
      incidents,
      alerts: alertDeliveries,
    });
  });

  router.patch('/monitors/:id', (req, res) => {
    const id = String(req.params.id);
    const parsed = updateMonitorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const data = { ...parsed.data };
    if (data.url !== undefined) {
      const urlCheck = validateHttpUrl(data.url, { blockPrivateIps });
      if (!urlCheck.valid || !urlCheck.normalizedUrl) {
        res.status(400).json({ error: urlCheck.error ?? 'Invalid monitor URL' });
        return;
      }
      data.url = urlCheck.normalizedUrl;
    }

    if (data.webhookUrl !== undefined && data.webhookUrl !== null && data.webhookUrl !== '') {
      const webhookCheck = validateHttpUrl(data.webhookUrl, { blockPrivateIps });
      if (!webhookCheck.valid || !webhookCheck.normalizedUrl) {
        res.status(400).json({ error: `Invalid webhookUrl: ${webhookCheck.error}` });
        return;
      }
      data.webhookUrl = webhookCheck.normalizedUrl;
    } else if (data.webhookUrl === '') {
      data.webhookUrl = null;
    }

    const updated = repo.updateMonitor(id, data);
    if (!updated) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    events.emit({ type: 'monitor.updated', payload: { monitor: updated } });
    res.json({ monitor: updated });
  });

  router.delete('/monitors/:id', (req, res) => {
    const id = String(req.params.id);
    const deleted = repo.deleteMonitor(id);
    if (!deleted) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    events.emit({ type: 'monitor.deleted', payload: { monitorId: id } });
    res.status(204).send();
  });

  router.post('/monitors/:id/check', async (req, res) => {
    const id = String(req.params.id);
    const existing = repo.getMonitorById(id);
    if (!existing) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const result = await worker.runCheck(id);
    if (!result) {
      res.status(409).json({ error: 'Check already in flight for this monitor' });
      return;
    }

    const checks = repo.listChecks(id, 200);
    const metrics = computeMonitorMetrics(result.monitor, checks);
    res.json({
      monitor: result.monitor,
      check: result.check,
      metrics,
    });
  });

  router.post('/monitors/:id/test-alert', async (req, res) => {
    const id = String(req.params.id);
    const monitor = repo.getMonitorById(id);
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }
    if (!monitor.webhookUrl) {
      res.status(400).json({ error: 'Monitor has no webhookUrl configured' });
      return;
    }

    const delivery = await alerts.sendTestAlert(monitor);
    res.status(delivery.success ? 200 : 502).json({ delivery });
  });

  router.get('/monitors/:id/checks', (req, res) => {
    const id = String(req.params.id);
    const monitor = repo.getMonitorById(id);
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const rawLimit = Number.parseInt(String(req.query.limit ?? '100'), 10);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
    const checks = repo.listChecks(id, limit);
    res.json({ checks });
  });

  router.get('/monitors/:id/metrics', (req, res) => {
    const id = String(req.params.id);
    const monitor = repo.getMonitorById(id);
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const rawLimit = Number.parseInt(String(req.query.limit ?? '200'), 10);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 200;
    const checks = repo.listChecks(id, limit);
    res.json({ metrics: computeMonitorMetrics(monitor, checks) });
  });

  return router;
}
