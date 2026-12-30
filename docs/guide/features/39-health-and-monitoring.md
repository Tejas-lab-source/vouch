# Feature 39 · Health checks, metrics, logs and error tracking

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

This is how the team knows the server is alive and healthy. **Health checks** answer "am I
running?" and "can I serve?". **Metrics** are numbers over time, for example request speed or
queue length. **Logs** are lines of text about each request. **Error tracking** (Sentry) collects
crashes. **Alerts** message the team when a number goes bad.

## 2. Status and flag

**Status: Working** in the code. No flag. Each outside part switches on only when its setting is
present:

| Part                              | Setting                       | Code default                     |
| --------------------------------- | ----------------------------- | -------------------------------- |
| Internal `/metrics`               | `METRICS_PORT`                | 9464                             |
| Public scrape `/internal/metrics` | `METRICS_SCRAPE_TOKEN`        | unset (the route does not exist) |
| Sentry (API)                      | `SENTRY_DSN`                  | unset (off)                      |
| Tracing (OpenTelemetry)           | `OTEL_EXPORTER_OTLP_ENDPOINT` | unset (off)                      |
| Log level                         | `LOG_LEVEL`                   | `info`                           |

I cannot see whether Grafana and Sentry are connected in production (Not confirmed).

## 3. What the user sees

Students see nothing. Operators see:

1. `GET /health` → `{ "status": "ok" }` when the process runs.
2. `GET /ready` → `ready` or `not_ready`, with a check for Postgres, Redis and migrations.
3. Grafana dashboards (one per module) and alerts such as "API 5xx above 2%", "Outbox lag above
   60 s" or "Backup older than 26 hours".
4. Sentry issues for server errors (5xx) and for crashes in the web, admin and mobile apps.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant LB as Render health check
  participant API as API process
  participant P as Postgres
  participant R as Redis
  participant G as Grafana Cloud
  participant S as Sentry
  LB->>API: GET /ready
  API->>P: ping and check migrations
  API->>R: ping
  API-->>LB: ready or not_ready
  G->>API: GET /internal/metrics (bearer token)
  API->>P: read ops gauges (outbox lag, backup age)
  API-->>G: Prometheus text
  G->>G: evaluate 33 alert rules
  API->>S: 5xx error (scrubbed)
```

## 5. Full code flow

**Health:**

1. `registerHealthRoutes` (`apps/api/src/platform/health.js`) adds `/health` and `/ready`. Both run
   with logging off, so polling does not flood the logs.
2. `/ready` uses `createReadiness`: each check (Postgres, Redis, expected migrations) must answer
   within 1 second (`CHECK_TIMEOUT_MS`). It logs only when readiness changes. The answer matches
   `ReadyResponse`.

**Metrics:**

3. `createMetrics` (`apps/api/src/platform/metrics.js`) makes the registry: process and event-loop
   metrics, `http_request_duration_seconds`, `http_requests_errors_total`,
   `usecase_duration_seconds` and `vouch_shed_total` (requests refused under overload).
4. `startMetricsServer` serves `/metrics` on its own port (`METRICS_PORT`, never the public port).
5. When `METRICS_SCRAPE_TOKEN` is set, `registerScrapeRoute` (`apps/api/src/platform/http.js`)
   adds `GET /internal/metrics` (`SCRAPE_PATH`) on the public port for Grafana Cloud. The bearer
   token is compared in constant time. Any wrong request gets the same 404 as an unknown route.
6. Operational gauges are read when metrics are scraped: `vouch_outbox_lag_seconds`,
   `vouch_outbox_unpublished`, `vouch_dead_letter_jobs{queue}`,
   `vouch_queue_oldest_waiting_seconds{queue}`, `vouch_backup_age_seconds` and
   `vouch_redis_memory_ratio`. Modules add their own gauges (for example radar and gossip queues).

**Logs and tracing:**

7. `createLogger` (`apps/api/src/platform/logger.js`) uses **pino** (a fast JSON logger). Every line
   carries the request id, trace id and module from the async context. `REDACT_PATHS` replaces
   credentials, tokens, emails, OTP codes and message bodies with `[redacted]`.
8. Each request gets an id: the incoming `x-request-id` header, or a new UUID (`genReqId`). The
   id is sent back in the `x-request-id` header and in every error body (`requestId`), so a user's
   error can be found in the logs.
9. Tracing: the Docker image starts Node with `--import ./src/otel-preload.js`
   (`apps/api/src/otel-preload.js`). With an OTLP endpoint it starts OpenTelemetry before any
   library loads. `startTracing` (`apps/api/src/platform/observability.js`) then does nothing.

**Error tracking:**

10. `startErrorReporting` (`apps/api/src/platform/observability.js`), called from
    `apps/api/src/main.js` with `SENTRY_DSN`, reports 5xx errors. `scrubErrorEvent` removes request
    bodies, query strings and any position-like key. A Radar error keeps only its type, stack,
    route and method.
11. Clients: `apps/web/src/app/monitoring.js`, `apps/admin/src/app/monitoring.js` and
    `apps/mobile/src/app/monitoring.js` load Sentry only when a DSN is configured.

**Dashboards and alerts:**

12. `infra/grafana/dashboards/` holds one dashboard per module (for example `overview.json`,
    `chat.json`, `radar.json`). `infra/grafana/alerts.json` holds 33 alert rules.
    `infra/grafana/build.js` builds them, and `infra/grafana/sync.js` uploads them to Grafana Cloud.
13. After a production deploy, `scripts/deploy-watch.js` reads `/internal/metrics` and `/ready`,
    and fails (so the workflow rolls back) when the 5xx share is too high.

## 6. Data flow with fake examples

```json
{
  "status": "not_ready",
  "checks": { "postgres": "ok", "redis": "fail", "migrations": "ok" }
}
```

A log line (shortened):

```json
{
  "level": 30,
  "time": 1798635500000,
  "requestId": "6f1c…",
  "traceId": "4bf92f35…",
  "module": "chat",
  "msg": "message sent",
  "headers": { "authorization": "[redacted]" }
}
```

## 7. Tables and Redis keys

Reads only: `platform.outbox` (lag), `platform.backup_runs` (backup age), the BullMQ queues and
Redis `INFO memory`. Nothing is written.

## 8. External services

Grafana Cloud (metrics and alerts), Sentry (errors), an OTLP tracing backend (optional) and
Render (health checks and restarts).

## 9. Security checks and limits

- `/metrics` is on a private port. The public scrape route needs a secret token and hides itself.
- Logs never contain tokens, passwords, emails, OTP codes or message bodies.
- Sentry events are scrubbed, and Radar errors are reduced to the bare minimum.
- Health routes reveal only `ok` or `fail` per check, never details.

## 10. What can go wrong

| Problem                     | What happens                                                  |
| --------------------------- | ------------------------------------------------------------- |
| Postgres or Redis down      | `/ready` says `not_ready`, and Render stops sending traffic   |
| Metric scrape fails         | The alert "API not scraped" fires                             |
| An ops gauge read fails     | It is logged, the old value stays, and the scrape still works |
| Too many 5xx after a deploy | `deploy-watch.js` fails and the workflow rolls back           |

## 11. Tests that cover it

- `apps/api/test/platform/logger.test.js` (redaction and context).
- `apps/api/test/platform/observability.test.js` (scrubbing) and
  `apps/api/test/platform/otel-preload.test.js`.
- `apps/api/test/platform/ops-gauges.test.js` (operational gauges).
- `apps/api/test/platform/grafana.test.js` (dashboards and alerts are valid).
- `apps/api/test/platform/smoke.integration.test.js` (health and readiness).
- `apps/api/test/platform/deploy-scripts.test.js` and
  `apps/api/test/platform/deploy-workflow.test.js`.

## 12. Summary

1. `/health` says the process runs, and `/ready` checks Postgres, Redis and migrations.
2. Metrics live on a private port, with a token-protected route for Grafana Cloud.
3. Logs are JSON, carry a request id, and hide secrets and personal data.
4. Sentry and tracing turn on only when configured, and errors are scrubbed.
5. 33 alert rules and per-module dashboards are kept as code in `infra/grafana`.
