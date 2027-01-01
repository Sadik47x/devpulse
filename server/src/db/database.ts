import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  applySchema(db);
  return db;
}

function applySchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS monitors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'GET',
      interval_seconds INTEGER NOT NULL DEFAULT 30,
      timeout_ms INTEGER NOT NULL DEFAULT 5000,
      expected_status INTEGER NOT NULL DEFAULT 200,
      degraded_threshold_ms INTEGER NOT NULL DEFAULT 800,
      failure_threshold INTEGER NOT NULL DEFAULT 2,
      webhook_url TEXT,
      headers_json TEXT NOT NULL DEFAULT '{}',
      enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'UNKNOWN',
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT,
      last_latency_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS check_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id TEXT NOT NULL,
      status_code INTEGER,
      latency_ms INTEGER NOT NULL,
      ok INTEGER NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      checked_at TEXT NOT NULL,
      FOREIGN KEY (monitor_id) REFERENCES monitors(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_checks_monitor_time
      ON check_results (monitor_id, checked_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      monitor_id TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      started_at TEXT NOT NULL,
      resolved_at TEXT,
      duration_ms INTEGER,
      FOREIGN KEY (monitor_id) REFERENCES monitors(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_incidents_monitor_time
      ON incidents (monitor_id, started_at DESC);

    CREATE INDEX IF NOT EXISTS idx_incidents_status
      ON incidents (status, started_at DESC);

    CREATE TABLE IF NOT EXISTS alert_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id TEXT,
      monitor_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      webhook_url TEXT NOT NULL,
      success INTEGER NOT NULL,
      status_code INTEGER,
      error_message TEXT,
      delivered_at TEXT NOT NULL,
      FOREIGN KEY (monitor_id) REFERENCES monitors(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_alerts_monitor_time
      ON alert_deliveries (monitor_id, delivered_at DESC, id DESC);
  `);
}
