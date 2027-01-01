import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { createDatabase } from './database.js';
import { MonitorRepository } from './repository.js';

export function seedDemoData(repo: MonitorRepository): number {
  const existing = repo.listMonitors();
  if (existing.length > 0) {
    return 0;
  }

  const now = Date.now();

  const authMonitor = repo.createMonitor({
    name: 'Auth Service Health',
    url: 'https://httpbin.org/status/200',
    method: 'GET',
    intervalSeconds: 30,
    degradedThresholdMs: 500,
    failureThreshold: 2,
  });

  const gatewayMonitor = repo.createMonitor({
    name: 'Public API Gateway',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    method: 'GET',
    intervalSeconds: 60,
    degradedThresholdMs: 600,
    failureThreshold: 2,
  });

  const githubApiMonitor = repo.createMonitor({
    name: 'GitHub Zen Endpoint',
    url: 'https://api.github.com/zen',
    method: 'GET',
    intervalSeconds: 60,
    degradedThresholdMs: 700,
    failureThreshold: 2,
  });

  const samples: Array<{ monitorId: string; latencies: number[]; failAtIndex?: number }> = [
    {
      monitorId: authMonitor.id,
      latencies: [92, 105, 118, 99, 140, 112, 128, 104, 165, 110, 121, 95, 134, 108, 142],
    },
    {
      monitorId: gatewayMonitor.id,
      latencies: [180, 210, 195, 240, 650, 230, 190, 205, 215, 198, 720, 225],
      failAtIndex: 4,
    },
    {
      monitorId: githubApiMonitor.id,
      latencies: [75, 82, 88, 79, 91, 84, 77, 86, 95, 80],
    },
  ];

  for (const sample of samples) {
    sample.latencies.forEach((latencyMs, idx) => {
      const checkedAt = new Date(now - (sample.latencies.length - idx) * 60_000).toISOString();
      const failed = sample.failAtIndex === idx;
      const status = failed ? 'DOWN' : latencyMs > 600 ? 'DEGRADED' : 'UP';

      repo.recordCheck({
        monitorId: sample.monitorId,
        statusCode: failed ? 503 : 200,
        latencyMs,
        ok: !failed,
        status,
        errorMessage: failed ? 'Expected HTTP 200, got 503' : null,
        checkedAt,
        consecutiveFailures: 0,
      });
    });
  }

  const incidentStart = new Date(now - 10 * 60_000).toISOString();
  const incidentEnd = new Date(now - 8 * 60_000).toISOString();
  const incident = repo.openIncident(
    gatewayMonitor.id,
    'Expected HTTP 200, got 503',
    incidentStart
  );
  repo.resolveIncident(incident.id, incidentEnd);

  return 3;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  const config = loadConfig();
  const db = createDatabase(config.dbPath);
  const repo = new MonitorRepository(db);
  const count = seedDemoData(repo);
  if (count === 0) {
    console.log(`Database already has ${repo.listMonitors().length} monitor(s); skipping seed.`);
  } else {
    console.log(`Seeded ${count} monitors into ${config.dbPath}`);
  }
  db.close();
}
