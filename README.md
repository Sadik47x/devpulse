# DevPulse

A local API uptime, latency, and webhook alerting tool built with React, TypeScript, Express, and SQLite.

I built this to track response times and downtime across my backend APIs without relying on paid external monitoring tools.

## What it does

- Polls HTTP/HTTPS endpoints (`GET`, `HEAD`, `POST`) on configurable intervals with request timeouts and custom headers
- Calculates `p50`, `p95`, `p99`, average latency, and uptime percentage per endpoint
- Marks endpoints as `DEGRADED` when response time crosses a threshold, and opens incidents only after consecutive failures (`failureThreshold`)
- Automatically resolves open incidents when an endpoint recovers and records downtime duration
- Dispatches JSON webhook alerts (works with Discord, Slack, or custom webhook endpoints) and logs delivery status
- Streams check results, incidents, and webhook events to the dashboard over Server-Sent Events (`/api/stream`)

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js 24 (`node:sqlite` in WAL mode), Express 5, Zod
- **Tests:** Node built-in test runner (`node:test`) with local mock HTTP and webhook servers

## Running locally

Requires **Node.js 24+** (uses built-in `node:sqlite`, so no native build tools are needed).

```bash
git clone https://github.com/Sadik47x/devpulse.git
cd devpulse
npm run install:all
npm run dev
```

- Dashboard: `http://localhost:5173`
- API server: `http://localhost:4000`

You can click **Load Sample Endpoints** on the empty dashboard, or seed sample data from the terminal:

```bash
npm run seed
```

### Production build

```bash
npm run build
npm start
```

When `client/dist` is built, the Express server serves both the API and the React frontend on port `4000`.

### Checks and tests

```bash
npm run typecheck
npm test
```

## API routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Server health check |
| `GET` | `/api/summary` | Overall monitor counts, uptime %, avg p95 latency |
| `GET` | `/api/monitors` | List monitors with metrics and recent checks |
| `POST` | `/api/monitors` | Create a monitor |
| `GET` | `/api/monitors/:id` | Monitor details, metrics, checks, incidents, alerts |
| `PATCH` | `/api/monitors/:id` | Update or pause/resume a monitor |
| `DELETE` | `/api/monitors/:id` | Delete a monitor |
| `POST` | `/api/monitors/:id/check` | Run an immediate check |
| `POST` | `/api/monitors/:id/test-alert` | Send a test webhook payload |
| `GET` | `/api/incidents` | List open and resolved incidents |
| `GET` | `/api/alerts` | List webhook delivery logs |
| `GET` | `/api/stream` | SSE stream for live dashboard updates |
| `POST` | `/api/demo/seed` | Seed sample monitors if database is empty |

## Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `4000` | API port |
| `DB_PATH` | `./data/devpulse.db` | SQLite database file path |
| `POLL_TICK_MS` | `5000` | Scheduler loop interval in ms |
| `MAX_CONCURRENT_CHECKS` | `5` | Max concurrent endpoint checks |
| `BLOCK_PRIVATE_IPS` | `false` | Set `true` to block localhost/private IP targets |
| `CORS_ORIGIN` | `*` | Allowed CORS origin |
| `DISABLE_WORKER` | `false` | Set `true` to disable background polling |
