# System Logs Dashboard — Frontend API Reference

**Migrations:** `215_observability_audit_logs.sql`, `216_observability_jobs_integrations.sql`  
**Base path:** `/api/v1/observability`  
**RBAC:** All endpoints require `Authorization: Bearer <token>` and **`system_logs` → `can_view`**.

---

## Standard response envelope

Every endpoint returns:

```json
{
  "status": 200,
  "message": "Human-readable message",
  "data": { }
}
```

Errors use the same shape with `data: null` and `status` 400 / 401 / 403 / 404 / 500.

---

## Request ID correlation (important for FE)

- Every API response includes header **`X-Request-Id`** (UUID).
- Store this on support tickets / error toasts; use it in **Request Investigator**.
- Business events (order stages, task automation, etc.) link via `metadata.requestId` when created during that HTTP request.

**Note:** Request traces are **not** logged for every GET. By default only **POST/PUT/PATCH/DELETE**, **status ≥ 400**, and **slow requests** (default ≥ 3000 ms) are persisted. Overview “failed API” widgets use `status=error`, not all traffic.

---

## 1. Dashboard metadata

```
GET /api/v1/observability/dashboard/meta
```

**Query:** none

**Message:** `Log dashboard metadata retrieved successfully`

**Response `data`:**

```json
{
  "sections": [
    {
      "key": "request_traces",
      "title": "API & Request Traces",
      "description": "Mutations, errors, and slow requests. Search by Request ID for full technical trace.",
      "filters": ["requestId", "method", "route", "statusCode", "actorType", "dateRange"]
    },
    {
      "key": "auth_security",
      "title": "Authentication & Security",
      "description": "CRM and PA portal login, logout, and password-related events.",
      "filters": ["portal", "action", "success", "userId", "dateRange"]
    },
    {
      "key": "request_investigator",
      "title": "Request Investigator",
      "description": "Enter a Request ID to see HTTP summary plus linked business events.",
      "filters": ["requestId"]
    },
    {
      "key": "business_activity",
      "title": "Business Activity (existing)",
      "description": "Client timeline, order stage history, PA activity — use entity screens; link via Request ID when present.",
      "embeddedIn": ["client_profile", "order_detail", "pa_portal"]
    },
    {
      "key": "integrations",
      "title": "Integrations",
      "description": "Outbound calls to AML HQ, Outlook, Xero, Mailchimp, and other third-party APIs.",
      "apiPath": "/api/v1/observability/integrations",
      "filters": ["integration", "success", "operation", "requestId", "dateRange"]
    },
    {
      "key": "background_jobs",
      "title": "Background Jobs",
      "description": "BullMQ queue activity: task automation, AML, email campaigns, order-form processing.",
      "apiPath": "/api/v1/observability/background-jobs",
      "summaryApiPath": "/api/v1/observability/background-jobs/summary",
      "filters": ["queueName", "status", "jobId", "requestId", "dateRange"]
    }
  ],
  "actorTypes": [
    { "key": "crm_user", "label": "CRM Staff" },
    { "key": "pa_user", "label": "PA Portal" },
    { "key": "anonymous", "label": "Anonymous / Public" },
    { "key": "api_key", "label": "API Key" }
  ],
  "authActions": [
    "login_success",
    "login_failed",
    "logout",
    "password_reset_requested",
    "password_reset_completed",
    "signup_success"
  ],
  "integrations": [
    { "key": "aml_hq", "label": "AML HQ" },
    { "key": "outlook", "label": "Microsoft Outlook" },
    { "key": "xero", "label": "Xero" },
    { "key": "mailchimp", "label": "Mailchimp" },
    { "key": "ses", "label": "Amazon SES" },
    { "key": "3cx", "label": "3CX Telephony" }
  ],
  "jobStatuses": ["created", "started", "completed", "failed"],
  "queueNames": [
    "amlOrchestration",
    "taskAutomation",
    "emailCampaignProcess",
    "emailCampaignSend",
    "orderFormUnlinked"
  ]
}
```

**FE notes**

- Use `sections[]` to build tabs (not a flat `["overview", ...]` list).
- There is **no dedicated Overview API** — build overview widgets from filtered list calls (see §8).
- `business_activity` has no list API here; use existing Client / Order / PA screens.

---

## 2. Request traces (list)

```
GET /api/v1/observability/request-traces
```

**Message:** `Request traces retrieved successfully`

### Query parameters

| Parameter | Aliases | Type | Notes |
|-----------|---------|------|-------|
| `page` | — | number | Default `1` |
| `limit` | — | number | Default `25`, max `100` |
| `request_id` | `requestId` | UUID | Exact match |
| `method` | — | string | Uppercased server-side (e.g. `PATCH`) |
| `route` | — | string | Partial match on normalized route |
| `status` | `status_code`, `statusCode` | string/number | See status mapping below |
| `actor_type` | `actorType` | string | `crm_user`, `pa_user`, `anonymous`, `api_key` |
| `actor_id` | `actorId` | UUID | |
| `from` | `start_date`, `startDate` | ISO date | `created_at >= from` |
| `to` | `end_date`, `endDate` | ISO date | `created_at <= to` |

**Status filter mapping**

| Query value | Effect |
|-------------|--------|
| `error` or `errors` | `status_code >= 400` |
| `5xx` | `status_code >= 500` |
| `4xx` | `400 <= status_code <= 499` |
| `404`, `500`, etc. | Exact status code |

**Example**

```
GET /api/v1/observability/request-traces?page=1&limit=25&status=error&method=PATCH
```

**Response `data`:**

```json
{
  "items": [
    {
      "id": "uuid",
      "requestId": "uuid",
      "method": "PATCH",
      "route": "/api/v1/tasks/:id/status",
      "path": "/api/v1/tasks/550e8400-e29b-41d4-a716-446655440000/status",
      "statusCode": 422,
      "durationMs": 45,
      "actorType": "crm_user",
      "actorId": "uuid",
      "ipHash": "sha256...",
      "userAgent": "Mozilla/5.0 ...",
      "errorMessage": null,
      "createdAt": "2026-07-03T10:00:00.000Z"
    }
  ],
  "meta": {
    "total": 145,
    "page": 1,
    "limit": 25,
    "total_pages": 6
  }
}
```

---

## 3. Request investigator (detail)

```
GET /api/v1/observability/request-traces/:requestId
```

**Path:** `requestId` — UUID (same as `X-Request-Id`)

**Message:** `Request trace detail retrieved successfully`  
**404:** `Request trace not found`

**Response `data`:**

```json
{
  "requestId": "uuid",
  "traces": [
    {
      "id": "uuid",
      "requestId": "uuid",
      "method": "PATCH",
      "route": "/api/v1/orders/:id/stages",
      "path": "/api/v1/orders/.../stages",
      "statusCode": 200,
      "durationMs": 128,
      "actorType": "crm_user",
      "actorId": "uuid",
      "ipHash": "...",
      "userAgent": "...",
      "errorMessage": null,
      "createdAt": "2026-07-03T10:15:01.000Z"
    }
  ],
  "linkedEvents": [
    {
      "source": "order_stage",
      "id": "uuid",
      "title": "set_active",
      "createdAt": "2026-07-03T10:15:02.000Z",
      "metadata": { "orderId": "uuid", "note": "..." }
    },
    {
      "source": "integration",
      "id": "uuid",
      "title": "POST api.amlhq.com/client",
      "success": true,
      "createdAt": "2026-07-03T10:15:03.000Z",
      "metadata": {
        "integration": "aml_hq",
        "method": "POST",
        "endpoint": "api.amlhq.com/client",
        "statusCode": 200,
        "durationMs": 890,
        "errorMessage": null
      }
    }
  ]
}
```

### `linkedEvents[].source` values

| `source` | Description |
|----------|-------------|
| `auth_audit` | Login / logout / password events (`success` on event) |
| `order_stage` | `order_service_stage_events` |
| `task_automation` | `task_automation_logs` |
| `client_activity` | `task_activities_client` |
| `pa_activity` | `pa_activity_logs` |
| `background_job` | `background_job_logs` |
| `integration` | `integration_request_logs` |

Events are sorted ascending by `createdAt`.

---

## 4. Authentication & security events

```
GET /api/v1/observability/auth-events
```

**Message:** `Auth audit events retrieved successfully`

### Query parameters

| Parameter | Aliases | Type | Notes |
|-----------|---------|------|-------|
| `portal` | — | string | `crm` or `pa` |
| `action` | — | string | See `authActions` in meta |
| `success` | — | boolean | `true` / `false` |
| `user_id` | `userId` | UUID | CRM user |
| `request_id` | `requestId` | UUID | |
| `from` / `to` | date aliases | ISO | |
| `page` / `limit` | — | number | limit max `100` |

**Example**

```
GET /api/v1/observability/auth-events?portal=crm&success=false&limit=5
```

**Response `data`:**

```json
{
  "items": [
    {
      "id": "uuid",
      "requestId": "uuid",
      "portal": "crm",
      "userId": "uuid",
      "paClientId": null,
      "action": "login_failed",
      "success": false,
      "failureReason": "Invalid password",
      "ipHash": "...",
      "userAgent": "...",
      "metadata": {},
      "createdAt": "2026-07-03T08:00:00.000Z"
    }
  ],
  "meta": {
    "total": 36,
    "page": 1,
    "limit": 25,
    "total_pages": 2
  }
}
```

---

## 5. Background job logs

```
GET /api/v1/observability/background-jobs
```

**Message:** `Background job logs retrieved successfully`

### Query parameters

| Parameter | Aliases | Type |
|-----------|---------|------|
| `queue_name` | `queueName` | string |
| `status` | — | `created`, `started`, `completed`, `failed` |
| `job_id` | `jobId` | string |
| `request_id` | `requestId` | UUID |
| `from` / `to` | — | ISO |
| `page` / `limit` | — | number |

**Response `data`:**

```json
{
  "items": [
    {
      "id": "uuid",
      "requestId": "uuid",
      "queueName": "taskAutomation",
      "jobName": "create-task",
      "jobId": "12345",
      "status": "failed",
      "attempt": 3,
      "durationMs": 1200,
      "errorMessage": "Unable to create task",
      "metadata": {
        "orderServiceId": "uuid",
        "clientId": "uuid"
      },
      "createdAt": "2026-07-03T09:20:00.000Z"
    }
  ],
  "meta": {
    "total": 70,
    "page": 1,
    "limit": 25,
    "total_pages": 3
  }
}
```

---

## 6. Background job queue summary (live BullMQ)

```
GET /api/v1/observability/background-jobs/summary
```

**Query:** none  
**Message:** `Background job queue summary retrieved successfully`

**Response `data`:**

```json
{
  "bullBoardEnabled": true,
  "bullBoardPath": "/api/v1/admin/queues",
  "queues": [
    {
      "queueName": "amlOrchestration",
      "counts": {
        "waiting": 4,
        "active": 1,
        "completed": 1200,
        "failed": 2,
        "delayed": 0,
        "paused": 0
      }
    },
    {
      "queueName": "emailCampaignProcess",
      "counts": null,
      "unavailable": true
    }
  ]
}
```

**FE notes**

- `unavailable: true` when Redis/queue is unreachable — show degraded UI.
- `bullBoardPath` is only useful when `bullBoardEnabled` is true (`BULL_BOARD_ENABLED=true` on server).

---

## 7. Integration request logs

```
GET /api/v1/observability/integrations
```

**Message:** `Integration request logs retrieved successfully`

### Query parameters

| Parameter | Aliases | Type |
|-----------|---------|------|
| `integration` | — | string | e.g. `aml_hq` |
| `success` | — | boolean |
| `operation` | — | string | Partial match |
| `request_id` | `requestId` | UUID |
| `from` / `to` | — | ISO |
| `page` / `limit` | — | number |

**Example**

```
GET /api/v1/observability/integrations?integration=aml_hq&success=false
```

**Response `data`:**

```json
{
  "items": [
    {
      "id": "uuid",
      "requestId": "uuid",
      "integration": "aml_hq",
      "operation": "POST api.amlhq.com/client",
      "method": "POST",
      "endpoint": "api.amlhq.com/client",
      "statusCode": 502,
      "success": false,
      "durationMs": 890,
      "retryCount": 1,
      "errorMessage": "Upstream timeout",
      "metadata": {},
      "createdAt": "2026-07-03T09:10:00.000Z"
    }
  ],
  "meta": {
    "total": 92,
    "page": 1,
    "limit": 25,
    "total_pages": 4
  }
}
```

---

## 8. Overview tab (no separate API)

Build the overview dashboard from existing endpoints:

| Widget | API | Query |
|--------|-----|-------|
| Failed API calls | `GET /request-traces` | `status=error&limit=5` |
| Failed logins | `GET /auth-events` | `success=false&limit=5` |
| Failed jobs | `GET /background-jobs` | `status=failed&limit=5` |
| Failed integrations | `GET /integrations` | `success=false&limit=5` |
| Queue health | `GET /background-jobs/summary` | — |
| Request investigator | `GET /request-traces/:requestId` | User-entered UUID |

Optional: call `GET /dashboard/meta` once on mount for filter dropdowns.

---

## 9. API summary

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/v1/observability/dashboard/meta` | GET | Tab config, filter enums, labels |
| `/api/v1/observability/request-traces` | GET | HTTP trace list |
| `/api/v1/observability/request-traces/:requestId` | GET | Investigator timeline |
| `/api/v1/observability/auth-events` | GET | Auth / security audit |
| `/api/v1/observability/background-jobs` | GET | Job lifecycle log |
| `/api/v1/observability/background-jobs/summary` | GET | Live queue counts |
| `/api/v1/observability/integrations` | GET | Outbound integration log |

---

## 10. Corrections vs earlier draft

| Topic | Earlier draft | Actual implementation |
|-------|---------------|----------------------|
| Dashboard `sections` | String array `["overview", ...]` | Rich objects with `key`, `title`, `filters`, `apiPath` |
| `actorTypes` / `integrations` | Plain strings | Objects `{ key, label }` |
| `actorTypes` | 3 values | Includes **`api_key`** |
| `queueNames` | 2 queues | **5 queues** (see meta) |
| Request trace items | Missing fields | Includes **`ipHash`**, **`userAgent`** |
| Integration items | Missing fields | Includes **`retryCount`**, **`metadata`** |
| Auth items | Missing fields | Includes **`ipHash`**, **`userAgent`**, **`metadata`** |
| Status filter | Only `error` | Also `4xx`, `5xx`, exact code |
| RBAC | Not documented | **`system_logs` / `can_view`** required |
| Overview | Implied separate section | **Widget composition only** — no overview API |
| Migrations | 214 & 215 | **`215`** (traces + auth) + **`216`** (jobs + integrations) on current branch |

---

## 11. FE implementation checklist

- [ ] Gate System Logs nav on RBAC `system_logs` view permission
- [ ] Send `Authorization: Bearer` on all observability calls
- [ ] Read `X-Request-Id` from responses; offer “copy request ID” on errors
- [ ] Use `GET /dashboard/meta` to populate filters (don’t hardcode queue/integration lists)
- [ ] Paginate with `meta.page`, `meta.limit`, `meta.total`, `meta.total_pages`
- [ ] Investigator: validate UUID before calling detail endpoint
- [ ] Handle 403 (no permission) and empty lists gracefully
- [ ] Overview: parallel fetch 4 list widgets + 1 summary (limit=5 on lists)

This API set is sufficient for the full System Logs Dashboard without additional backend endpoints.
