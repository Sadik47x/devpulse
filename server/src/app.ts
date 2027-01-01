import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig, type AppConfig } from './config.js';
import { createDatabase } from './db/database.js';
import { MonitorRepository } from './db/repository.js';
import { createHealthRouter } from './routes/health.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createMonitorsRouter } from './routes/monitors.js';
import { createStreamRouter } from './routes/stream.js';
import { AlertDispatcher } from './services/alerts.js';
import { PulseEventBus } from './services/events.js';
import { MonitorWorker } from './services/worker.js';

export interface DevPulseAppContext {
  app: Express;
  config: AppConfig;
  db: DatabaseSync;
  repo: MonitorRepository;
  events: PulseEventBus;
  alerts: AlertDispatcher;
  worker: MonitorWorker;
  close: () => void;
}

export function createDevPulseApp(configOverrides: Partial<AppConfig> = {}): DevPulseAppContext {
  const config = loadConfig(configOverrides);
  const db = createDatabase(config.dbPath);
  const repo = new MonitorRepository(db);
  const events = new PulseEventBus();
  const alerts = new AlertDispatcher(repo, events, {
    blockPrivateIps: config.blockPrivateIps,
  });
  const worker = new MonitorWorker(repo, alerts, events, {
    pollTickMs: config.pollTickMs,
    maxConcurrentChecks: config.maxConcurrentChecks,
    blockPrivateIps: config.blockPrivateIps,
  });

  const app = express();
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin,
    })
  );
  app.use(express.json({ limit: '256kb' }));

  app.use('/api', createHealthRouter());
  app.use(
    '/api',
    createMonitorsRouter({
      repo,
      worker,
      alerts,
      events,
      blockPrivateIps: config.blockPrivateIps,
    })
  );
  app.use('/api', createIncidentsRouter(repo));
  app.use('/api', createStreamRouter(events));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = path.resolve(currentDir, '../..', 'client', 'dist');
  const clientIndex = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(clientIndex)) {
    app.use(express.static(clientDistDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(clientIndex);
    });
  } else {
    app.use((_req, res) => {
      res.status(404).json({ error: 'Not found' });
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[devpulse] Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  const close = (): void => {
    worker.stop();
    db.close();
  };

  return { app, config, db, repo, events, alerts, worker, close };
}
