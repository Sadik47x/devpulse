import path from 'node:path';

export interface AppConfig {
  port: number;
  dbPath: string;
  pollTickMs: number;
  maxConcurrentChecks: number;
  blockPrivateIps: boolean;
  corsOrigin: string;
  disableWorker: boolean;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === 'true' || value === '1';
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: parsePositiveInt(process.env.PORT, 4000),
    dbPath: process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'devpulse.db'),
    pollTickMs: parsePositiveInt(process.env.POLL_TICK_MS, 5000),
    maxConcurrentChecks: parsePositiveInt(process.env.MAX_CONCURRENT_CHECKS, 5),
    blockPrivateIps: parseBoolean(process.env.BLOCK_PRIVATE_IPS, false),
    corsOrigin: process.env.CORS_ORIGIN || '*',
    disableWorker: parseBoolean(process.env.DISABLE_WORKER, false),
    ...overrides,
  };
}
