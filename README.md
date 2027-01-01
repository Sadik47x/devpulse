# DevPulse — API Uptime, p95 Latency & Webhook Alert Monitor

A lightweight, self-hosted API health monitoring engine built with **Node.js (v24 built-in `node:sqlite`)**, **TypeScript**, and **Express 5**, featuring automated background polling, latency percentile analytics (`p50` / `p95` / `p99`), anti-blip incident detection, Slack/Discord/JSON webhook alerts, and real-time **Server-Sent Events (SSE)**.

> **Build Roadmap**
> - **Day 1 (Implemented):** SQLite WAL persistence, concurrency-bounded poller worker, percentile metrics engine, incident state machine, webhook alert dispatcher, REST + SSE API, and end-to-end integration tests.
> - **Day 2 (Next):** Interactive React + Vite + TypeScript + Tailwind monitoring dashboard (`client/`) with live SSE updates, latency charts, incident timeline, and webhook tester.

---

## Architecture

```mermaid
flowchart LR
    Worker["Background Poller Worker\n(concurrency-bounded)"] --> Checker["HTTP Checker\n(AbortController timeout)"]
    Checker --> Repo["SQLite Store (WAL)\nmonitors, check_results, incidents, alert_deliveries"]
    Worker --> State["Incident State Machine\n(failureThreshold & recovery)"]
    State --> Alerts["Webhook Alert Dispatcher\n(Slack / Discord / JSON)"]
    Worker --> Bus["Typed PulseEventBus"]
    Bus --> SSE["SSE Stream\nGET /api/stream"]
    Repo --> API["Express 5 REST API\n+ Zod Validation + Metrics"]
```

## Key Engineering Highlights

- **Zero-Native-Build SQLite (`node:sqlite`)**: Uses Node 24's built-in `DatabaseSync` with `WAL` journal mode, foreign-key cascades, and composite time-series indexes — no C++ toolchain required on Windows/Linux/macOS.
- **Anti-Blip Incident State Machine**: Only opens an incident and dispatches alerts after `failureThreshold` consecutive failures, then automatically resolves the incident and computes `durationMs` when the endpoint recovers.
- **Latency Distribution Metrics**: Computes linear-interpolated `p50`, `p95`, and `p99` latencies, min/max/avg, and uptime percentage per monitor and across the dashboard summary.
- **Defense-in-Depth URL Validation**: Enforces `http:`/`https:` schemes via Zod + URL validator, with an optional `BLOCK_PRIVATE_IPS=true` SSRF guard blocking loopback, RFC 1918, and cloud metadata (`169.254.169.254`) ranges.
- **Real-Time SSE Feed**: Streams `check.completed`, `incident.opened`, `incident.resolved`, `alert.delivered`, and monitor lifecycle events over `/api/stream`.

---

## Quickstart

### Prerequisites
- **Node.js >= 24.0.0** (uses built-in `node:sqlite`)

### Install & Run

```bash
npm --prefix server install
npm run seed         # Optional: populate sample monitors & historical checks
npm run dev          # Starts API + background worker on http://localhost:4000
```

### Verify Typecheck, Build & Tests

```bash
npm run typecheck
npm run build
npm test
```

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check and uptime |
| `GET` | `/api/summary` | Aggregate monitor status counts, overall uptime %, avg p95 latency |
| `GET` | `/api/monitors` | List all monitors with computed metrics and recent 20 checks |
| `POST` | `/api/monitors` | Create a new monitor (Zod-validated) |
| `GET` | `/api/monitors/:id` | Detailed monitor view with metrics, checks, incidents, and alerts |
| `PATCH` | `/api/monitors/:id` | Update monitor configuration or toggle `enabled` |
| `DELETE` | `/api/monitors/:id` | Delete monitor and cascade related records |
| `POST` | `/api/monitors/:id/check` | Trigger an immediate on-demand health check |
| `POST` | `/api/monitors/:id/test-alert` | Send a test JSON payload to the configured `webhookUrl` |
| `GET` | `/api/monitors/:id/checks` | Fetch check history (`?limit=100`) |
| `GET` | `/api/monitors/:id/metrics` | Compute uptime & latency percentiles (`?limit=200`) |
| `GET` | `/api/incidents` | List incidents (`?status=OPEN\|RESOLVED&monitorId=...`) |
| `GET` | `/api/alerts` | List webhook alert delivery logs (`?monitorId=...`) |
| `GET` | `/api/stream` | Server-Sent Events stream of live monitor and incident events |

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | HTTP server port |
| `DB_PATH` | `./data/devpulse.db` | SQLite database file path (or `:memory:`) |
| `POLL_TICK_MS` | `5000` | Scheduler tick interval in milliseconds |
| `MAX_CONCURRENT_CHECKS` | `5` | Max parallel HTTP probes per tick |
| `BLOCK_PRIVATE_IPS` | `false` | Set `true` to block localhost/private/metadata IP targets |
| `CORS_ORIGIN` | `*` | Allowed CORS origin for frontend requests |
| `DISABLE_WORKER` | `false` | Set `true` to disable background polling |
