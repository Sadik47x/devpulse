import { createDevPulseApp } from './app.js';

const ctx = createDevPulseApp();

if (!ctx.config.disableWorker) {
  ctx.worker.start();
}

const server = ctx.app.listen(ctx.config.port, () => {
  console.log(`DevPulse server listening on http://localhost:${ctx.config.port}`);
  console.log(`SQLite database: ${ctx.config.dbPath}`);
});

function shutdown(signal: string): void {
  console.log(`\nReceived ${signal}, shutting down DevPulse...`);
  server.close(() => {
    ctx.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
