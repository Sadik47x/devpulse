import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createDevPulseApp } from '../src/app.js';

interface WebhookCall {
  event: string;
  text: string;
  monitor: { id: string; name: string; status: string };
  incident?: { id: string; status: string; reason: string; durationMs: number | null };
}

function listenServer(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve(addr.port);
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

test('DevPulse API end-to-end monitor lifecycle, incidents, and webhook alerts', async () => {
  let targetMode: 'ok' | 'fail' | 'slow' = 'ok';
  const receivedWebhooks: WebhookCall[] = [];

  const targetServer = http.createServer((_req, res) => {
    if (targetMode === 'fail') {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
      return;
    }
    if (targetMode === 'slow') {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, slow: true }));
      }, 120);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  const webhookServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as WebhookCall;
      receivedWebhooks.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ received: true }));
    });
  });

  const targetPort = await listenServer(targetServer);
  const webhookPort = await listenServer(webhookServer);

  const ctx = createDevPulseApp({
    dbPath: ':memory:',
    disableWorker: true,
    blockPrivateIps: false,
  });

  const apiServer = http.createServer(ctx.app);
  const apiPort = await listenServer(apiServer);
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as { status: string };
    assert.equal(healthBody.status, 'ok');

    // 2. Reject invalid monitor payload
    const badRes = await fetch(`${baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', url: 'ftp://bad' }),
    });
    assert.equal(badRes.status, 400);

    // 3. Create monitor targeting mock server
    const createRes = await fetch(`${baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Payments Service',
        url: `http://127.0.0.1:${targetPort}/health`,
        expectedStatus: 200,
        degradedThresholdMs: 60,
        failureThreshold: 2,
        webhookUrl: `http://127.0.0.1:${webhookPort}/hook`,
      }),
    });
    assert.equal(createRes.status, 201);
    const { monitor } = (await createRes.json()) as { monitor: { id: string; status: string } };
    assert.equal(monitor.status, 'UNKNOWN');

    // 4. Healthy check -> UP
    const upCheckRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}/check`, {
      method: 'POST',
    });
    assert.equal(upCheckRes.status, 200);
    const upData = (await upCheckRes.json()) as {
      monitor: { status: string };
      check: { ok: boolean; status: string };
    };
    assert.equal(upData.check.ok, true);
    assert.equal(upData.monitor.status, 'UP');

    // 5. Slow check -> DEGRADED
    targetMode = 'slow';
    const slowCheckRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}/check`, {
      method: 'POST',
    });
    const slowData = (await slowCheckRes.json()) as {
      monitor: { status: string };
      check: { ok: boolean; status: string; latencyMs: number };
    };
    assert.equal(slowData.check.ok, true);
    assert.equal(slowData.monitor.status, 'DEGRADED');
    assert.ok(slowData.check.latencyMs >= 60);

    // 6. Failure threshold gating: 1st failure does NOT open incident or fire webhook
    targetMode = 'fail';
    const fail1Res = await fetch(`${baseUrl}/api/monitors/${monitor.id}/check`, {
      method: 'POST',
    });
    const fail1Data = (await fail1Res.json()) as {
      monitor: { status: string; consecutiveFailures: number };
    };
    assert.equal(fail1Data.monitor.status, 'DOWN');
    assert.equal(fail1Data.monitor.consecutiveFailures, 1);
    assert.equal(receivedWebhooks.length, 0);

    // 7. 2nd consecutive failure opens incident and dispatches INCIDENT_OPENED webhook
    const fail2Res = await fetch(`${baseUrl}/api/monitors/${monitor.id}/check`, {
      method: 'POST',
    });
    const fail2Data = (await fail2Res.json()) as {
      monitor: { consecutiveFailures: number };
    };
    assert.equal(fail2Data.monitor.consecutiveFailures, 2);
    assert.equal(receivedWebhooks.length, 1);
    assert.equal(receivedWebhooks[0]?.event, 'INCIDENT_OPENED');
    assert.equal(receivedWebhooks[0]?.incident?.status, 'OPEN');

    // 8. Recovery resolves incident and dispatches INCIDENT_RESOLVED webhook
    targetMode = 'ok';
    const recoverRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}/check`, {
      method: 'POST',
    });
    const recoverData = (await recoverRes.json()) as {
      monitor: { status: string; consecutiveFailures: number };
    };
    assert.equal(recoverData.monitor.status, 'UP');
    assert.equal(recoverData.monitor.consecutiveFailures, 0);
    assert.equal(receivedWebhooks.length, 2);
    assert.equal(receivedWebhooks[1]?.event, 'INCIDENT_RESOLVED');
    assert.equal(receivedWebhooks[1]?.incident?.status, 'RESOLVED');

    // 9. Test webhook button endpoint
    const testAlertRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}/test-alert`, {
      method: 'POST',
    });
    assert.equal(testAlertRes.status, 200);
    assert.equal(receivedWebhooks.length, 3);
    assert.equal(receivedWebhooks[2]?.event, 'TEST');

    // 10. Detail + summary endpoints reflect checks, incidents, and alerts
    const detailRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}`);
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as {
      metrics: { totalChecks: number; successfulChecks: number; failedChecks: number };
      incidents: Array<{ status: string }>;
      alerts: Array<{ eventType: string; success: boolean }>;
    };
    assert.equal(detail.metrics.totalChecks, 5);
    assert.equal(detail.metrics.successfulChecks, 3);
    assert.equal(detail.metrics.failedChecks, 2);
    assert.equal(detail.incidents.length, 1);
    assert.equal(detail.incidents[0]?.status, 'RESOLVED');
    assert.equal(detail.alerts.length, 3);
    assert.ok(detail.alerts.every((a) => a.success));

    const summaryRes = await fetch(`${baseUrl}/api/summary`);
    assert.equal(summaryRes.status, 200);
    const summary = (await summaryRes.json()) as { totalMonitors: number; upCount: number };
    assert.equal(summary.totalMonitors, 1);
    assert.equal(summary.upCount, 1);

    // 11. Delete monitor
    const deleteRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleteRes.status, 204);

    const afterDeleteRes = await fetch(`${baseUrl}/api/monitors/${monitor.id}`);
    assert.equal(afterDeleteRes.status, 404);
  } finally {
    ctx.close();
    await closeServer(apiServer);
    await closeServer(targetServer);
    await closeServer(webhookServer);
  }
});

test('DevPulse SSE stream emits real-time monitor and check events', async () => {
  const ctx = createDevPulseApp({
    dbPath: ':memory:',
    disableWorker: true,
    blockPrivateIps: false,
  });
  const apiServer = http.createServer(ctx.app);
  const apiPort = await listenServer(apiServer);
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  const abortController = new AbortController();
  try {
    const streamRes = await fetch(`${baseUrl}/api/stream`, {
      signal: abortController.signal,
    });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get('content-type') ?? '', /text\/event-stream/);

    const reader = streamRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial ": connected" comment
    const firstChunk = await reader.read();
    const initialText = decoder.decode(firstChunk.value);
    assert.match(initialText, /: connected/);

    // Trigger monitor creation and verify SSE broadcast arrives
    const createRes = await fetch(`${baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Stream Check API',
        url: 'https://example.com/health',
      }),
    });
    assert.equal(createRes.status, 201);

    let buffer = '';
    while (!buffer.includes('event: monitor.created')) {
      const next = await reader.read();
      if (next.done) break;
      buffer += decoder.decode(next.value);
    }

    assert.match(buffer, /event: monitor\.created/);
    assert.match(buffer, /Stream Check API/);
    await reader.cancel();
  } finally {
    abortController.abort();
    ctx.close();
    await closeServer(apiServer);
  }
});

test('POST /api/demo/seed populates sample monitors only when empty', async () => {
  const ctx = createDevPulseApp({
    dbPath: ':memory:',
    disableWorker: true,
    blockPrivateIps: false,
  });
  const apiServer = http.createServer(ctx.app);
  const apiPort = await listenServer(apiServer);
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  try {
    const firstSeed = await fetch(`${baseUrl}/api/demo/seed`, { method: 'POST' });
    assert.equal(firstSeed.status, 201);
    const firstBody = (await firstSeed.json()) as { seeded: number };
    assert.equal(firstBody.seeded, 3);

    const secondSeed = await fetch(`${baseUrl}/api/demo/seed`, { method: 'POST' });
    assert.equal(secondSeed.status, 200);
    const secondBody = (await secondSeed.json()) as { seeded: number };
    assert.equal(secondBody.seeded, 0);

    const monitorsRes = await fetch(`${baseUrl}/api/monitors`);
    const { monitors } = (await monitorsRes.json()) as { monitors: unknown[] };
    assert.equal(monitors.length, 3);
  } finally {
    ctx.close();
    await closeServer(apiServer);
  }
});
