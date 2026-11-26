# CRM Logging — Architecture & Developer Guide

This document describes the **infrastructure logging layer** (Pino). It is separate from the **PostgreSQL observability system** that powers the System Logs Dashboard and Request Investigator.

---

## Architecture

```
Business / audit events          Infrastructure logs
        │                                │
        ▼                                ▼
   PostgreSQL                         Pino
        │                                │
        ▼                                ▼
 CRM Dashboard                   Console (today)
 Request Investigator            Loki (future)
 Auth / Jobs / Integrations      Grafana (future)
```

| Layer | Purpose | Storage | Consumers |
|-------|---------|---------|-----------|
| **Business observability** | Support, compliance, audit UI | PostgreSQL (`request_trace_summaries`, `auth_audit_logs`, `background_job_logs`, `integration_request_logs`) | CRM System Logs, Request Investigator |
| **Infrastructure logging** | Engineering diagnostics, ops | Pino → stdout / files / Loki | Developers, SRE, on-call |

**Do not** replace PostgreSQL observability with Grafana/Loki. Both systems coexist.

---

## Module layout

```
src/logger/
  index.js                      # Public exports
  logger.js                     # Pino root + Winston-compatible API
  config.js                     # Env-driven configuration
  serializers.js                # Error serialization
  request-context.js            # Trace context + job enrichment helpers
  request-logger.middleware.js  # HTTP infra logging (not DB traces)
  observability.js              # logDatabase, logRedis, logBull, etc.

src/infrastructure/logger/logger.js   # Backward-compatible re-export
src/infrastructure/logger/log-sanitize.js  # GDPR masking (unchanged contract)
```

Existing imports of `require('../infrastructure/logger/logger')` continue to work.

---

## Log levels

| Level | When to use |
|-------|-------------|
| `trace` | Very detailed flow (rare in production) |
| `debug` | Developer diagnostics (cache hits, parsing, verbose integration detail) |
| `info` | Normal business / infrastructure flow |
| `warn` | Recoverable problems, retries, degraded behaviour |
| `error` | Request or job failure, integration errors |
| `fatal` | Process-level failure before exit |

Never use `console.*` in runtime code except before logger initialization during bootstrap.

---

## Required log envelope

Every infrastructure log automatically includes (when available):

| Field | Required | Source |
|-------|----------|--------|
| `timestamp` | ✅ | Pino |
| `level` | ✅ | Pino |
| `service` | ✅ | `LOG_SERVICE` (default `crm-api`) |
| `environment` | ✅ | `NODE_ENV` |
| `message` | ✅ | Caller |
| `requestId` | ✅ on HTTP/workers | AsyncLocalStorage / job data |
| `correlationId` | Optional | `X-Correlation-Id` or job chain |
| `module` | Optional | `logger.child({ module })` |
| `actorType` / `actorId` / `userId` | Optional | Auth middleware + request finish |
| `durationMs` | Optional | Performance helper |

---

## Request IDs

- Header: `X-Request-Id` — reused when valid UUID, otherwise generated.
- Response: `X-Request-Id` always set (unless `REQUEST_ID_ENABLED=false`).
- All logs during the request inherit `requestId` via ALS mixin — no manual passing required.

Use this ID in support tickets and the Request Investigator (`GET /api/v1/observability/request-traces/:requestId`).

---

## Correlation IDs

- Header: `X-Correlation-Id` — reused when valid, otherwise generated.
- Response: `X-Correlation-Id` set on every HTTP response.
- BullMQ jobs receive `requestId` + `correlationId` via `enrichJobData()` when enqueued from HTTP.
- Workers restore ALS context with `runWithJobContext(job, fn)`.

Use `correlationId` to follow a business action across API → AML → email → task automation.

---

## GDPR masking (unchanged)

`src/infrastructure/logger/log-sanitize.js` masks/redacts sensitive fields in **log output only**. It does **not** alter API responses, database writes, or business audit rows.

Controlled by `LOG_REDACT` (default `true`).

Masked examples: email (partial), PPSN, phone, company numbers.  
Redacted examples: `password`, `refreshToken`, `accessToken`, `authorization`, `secret`, `cookie`, `jwt`, `apiKey`, `client_secret`.

---

## Performance logging

```javascript
logger.performance({
  module: 'orders',
  operation: 'Create Order',
  durationMs: 120,
  kind: 'http', // or 'job'
});
```

### HTTP thresholds (env)

| Duration | Level | Env |
|----------|-------|-----|
| &lt; 300 ms | `info` | default |
| 300–1000 ms | `warn` | `SLOW_REQUEST_MS=300`, `HTTP_PERF_ERROR_MS=1000` |
| &gt; 1000 ms | `error` | |

### BullMQ job thresholds

| Duration | Level | Env |
|----------|-------|-----|
| &lt; 5 s | `info` | default |
| 5–15 s | `warn` | `JOB_PERF_WARN_MS=5000` |
| &gt; 15 s | `error` | `JOB_PERF_ERROR_MS=15000` |

HTTP middleware uses `logger.performance()` on every completed request.

---

## Observability helpers

```javascript
const { logDatabase, logRedis, logBull, logIntegration, logCache, logWorker } = require('../logger/observability');

logBull('AML job enqueued', { queueName: 'amlOrchestration', jobId });
```

These write to Pino only — **not** PostgreSQL.

---

## Child loggers

```javascript
const orderLogger = require('../infrastructure/logger/logger').child({ module: 'orders' });
orderLogger.info('Order updated', { orderId });
```

---

## Logging ownership matrix

| Area | Pino | PostgreSQL observability |
|------|------|------------------------|
| HTTP requests | ✅ (all requests) | ✅ (mutations, errors, slow — selective) |
| Business / audit events | Optional debug | ✅ (order stages, task automation, etc.) |
| Authentication | ✅ errors | ✅ `auth_audit_logs` |
| Stack traces | ✅ | — |
| Redis / cache | ✅ | — |
| BullMQ workers | ✅ | ✅ `background_job_logs` |
| External APIs (AML, Outlook, Xero, etc.) | ✅ | ✅ `integration_request_logs` |

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `LOG_LEVEL` | `info` | Pino level |
| `LOG_PRETTY` | `true` in dev | Pretty console output |
| `LOG_REDACT` | `true` | GDPR sanitization on log output |
| `LOG_SERVICE` | `crm-api` | Service name in every log |
| `LOG_DIR` | — | Optional combined log file directory |
| `SLOW_REQUEST_MS` | `300` | HTTP performance warn threshold |
| `HTTP_PERF_ERROR_MS` | `1000` | HTTP performance error threshold |
| `JOB_PERF_WARN_MS` | `5000` | Job performance warn threshold |
| `JOB_PERF_ERROR_MS` | `15000` | Job performance error threshold |
| `REQUEST_ID_ENABLED` | `true` | HTTP request ID middleware |

PostgreSQL observability env vars (`REQUEST_TRACE_PERSIST`, `JOB_LOG_PERSIST`, etc.) are unchanged.

---

## Retention policy (recommended)

| System | Retention |
|--------|-----------|
| PostgreSQL observability | 1–2 years (business / compliance) |
| Pino console (development) | Session only |
| Pino files (`LOG_DIR`) | Rotate per ops policy |
| Loki (future) | 30–90 days |

---

## Future Loki integration

Change **only** `src/logger/logger.js` transport configuration:

```javascript
// pino.transport({
//   targets: [
//     { target: 'pino-loki', options: { host: process.env.LOKI_HOST } },
//   ],
// });
```

No application module imports need to change.

---

## Success metrics

### Phase 1 (complete)
- ✅ Pino behind existing `infrastructure/logger` import path
- ✅ Auto `requestId` / `correlationId` in infrastructure logs
- ✅ GDPR masking preserved (`LOG_REDACT`)
- ✅ No API or database schema changes
- ✅ No changes to PostgreSQL observability writes

### Phase 2 (complete)
- ✅ HTTP middleware logs method, route, IP, UA, duration, status
- ✅ `logger.performance()` with configurable thresholds
- ✅ Workers restore trace context from job data

### Phase 3 (future)
- Enable Loki transport in logger config only
- Grafana dashboards on `service`, `module`, `requestId`, `correlationId`

---

## Best practices

1. Use `logger.child({ module: 'your-module' })` in large services (AML, orders, email).
2. Pass errors as `{ err: error }` or `logger.error('message', { err: error })`.
3. Use `debug` for verbose integration payloads; use PostgreSQL integration logs for CRM UI history.
4. Link business audit metadata with `withRequestIdMetadata()` — unchanged from before.
5. Enqueue jobs with `enrichJobData()` so workers inherit trace context.

---

## Related documentation

- [System Logs Dashboard API](./SYSTEM_LOGS_DASHBOARD_API.md) — PostgreSQL observability endpoints for the CRM UI.

                     User
                       │
                       ▼
                  Express API
                       │
          ┌────────────┴─────────────┐
          │                          │
          ▼                          ▼
 Business Observability       Infrastructure Logging
          │                          │
          ▼                          ▼
    PostgreSQL                   Pino Logger
          │                          │
          ▼                          ▼
 CRM Dashboard                 Console / File
 Investigator                       │
 Auth                              ▼
 Jobs                          Loki (Future)
 Integrations                      │
 Order Timeline                    ▼
                               Grafana
                                   │
                                   ▼
                             Alertmanager
                                   │
                                   ▼
                             Slack / Email
