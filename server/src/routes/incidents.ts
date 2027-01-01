import { Router } from 'express';
import type { MonitorRepository } from '../db/repository.js';
import type { IncidentStatus } from '../types.js';

export function createIncidentsRouter(repo: MonitorRepository): Router {
  const router = Router();

  router.get('/incidents', (req, res) => {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    let status: IncidentStatus | undefined;
    if (statusParam === 'OPEN' || statusParam === 'RESOLVED') {
      status = statusParam;
    } else if (statusParam !== undefined) {
      res.status(400).json({ error: 'status must be OPEN or RESOLVED' });
      return;
    }

    const monitorId = typeof req.query.monitorId === 'string' ? req.query.monitorId : undefined;
    const rawLimit = Number.parseInt(String(req.query.limit ?? '100'), 10);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 100;

    const incidents = repo.listIncidents({ status, monitorId, limit });
    res.json({ incidents });
  });

  router.get('/alerts', (req, res) => {
    const monitorId = typeof req.query.monitorId === 'string' ? req.query.monitorId : undefined;
    const rawLimit = Number.parseInt(String(req.query.limit ?? '50'), 10);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

    const alerts = repo.listAlertDeliveries(monitorId, limit);
    res.json({ alerts });
  });

  return router;
}
