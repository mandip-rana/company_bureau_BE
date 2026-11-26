# Auto Task (Task Automation) Guide

This document explains the full Auto Task flow in Company Bureau CRM:

- how automation rules work
- which APIs FE should use
- payload/response examples
- trigger flow from Orders workflow
- required `.env` for local and production

---

## 1) What is implemented

Auto Task is implemented as:

- **Single `tasks` table** as source of truth (manual + auto)
  - `tasks.source`: `manual` or `auto`
  - `tasks.automation_rule_id`: points to rule when source is `auto`
  - `tasks.order_service_id`, `tasks.order_service_stage_id`: scope for workflow-triggered tasks
- **Rules table**: `task_automation_rules`
- **Execution log table**: `task_automation_logs`
- **Engine service**: `src/modules/tasks/task-automation.service.js`
- **Delayed jobs** via BullMQ:
  - queue: `src/queues/task-automation.queue.js`
  - worker: `src/workers/task-automation.worker.js`

---

## 2) Trigger flow (current)

Current live trigger is **`stage_change`**.

When a stage is activated in Orders workflow, backend calls automation after transaction commit:

1. stage activate / stage transition / stage-email activation happens
2. workflow transaction commits
3. `runStageChangeAutomation(...)` is called (async) **only when the stage row was not already `active` on that order service** (real activation: pending/completed/skipped → active)
4. at most **one concurrent** `runStageChangeAutomation` per `(order_service_id, order_service_stage_id)` (PostgreSQL advisory lock)
5. service loads context (`order`, `service`, `stage`, `client`) and verifies the stage is the **current active** stage for that service line
6. active rules of `trigger_type = stage_change` are evaluated
7. if matched:
   - immediate rule -> task is created now
   - delayed rule -> BullMQ job is queued and task is created later by worker

Hook points currently wired:

- `order.service.js` (`applyStageAction`, `activateOrderServiceStage`, company incorporation activation path)
- `order-service-stage-email.service.js` (after stage email activation, only when the stage was not already active)

**Guards (duplicate prevention):**

- **Already active:** manual activate, stage email, or incorporation path does **not** schedule automation if that stage was already `active` before the workflow step.
- **One run per activation:** overlapping schedules (e.g. advance + email race) — second run exits with `skipped_concurrent_stage_activation` (advisory lock).
- **Per-rule task dedupe** unchanged: `dedupe_scope` still limits duplicate open tasks per automation rule.

---

## 3) Rule model (important fields)

From `task_automation_rules`:

- `name`
- `trigger_type` (`stage_change`, etc.)
- `trigger_reference` (example: stage/service filters)
- `conditions_json` (supports legacy object + DSL)
- `task_template` (`title`, `description`, placeholders)
- `assign_to_logic`
- `due_in_days`
- `dedupe_scope` (`once_per_order_service`, `once_per_order`, `none`)
- Auto-created tasks default to **priority `Medium`** and **assign team** = the order service line’s team (`order_services.department_id` / `team_id` → `tasks.department_id`, shown as `departmentName` in task APIs). If the line has no team, the assignee user’s department is used when present.
- `task_type_label`, `activity_type_label`
- `task_create_strategy` (`immediate`, `delayed`)
- `delay_value`, `delay_unit` (`minutes`, `hours`, `days`) for delayed
- `auto_close_on_stage_change` (close prior open auto tasks for same rule + service)
- `is_active`
- `rule_group_key` (optional) — shared label across several rules so their auto-tasks form one **gate**
- `stage_completion_policy` — `none` (default), `advance_stage_when_group_tasks_done`, or `activate_target_stage_when_group_tasks_done` (see §3.1)
- `completion_target_stage_key` — optional; for `activate_target_stage_when_group_tasks_done` (e.g. `job_completed_mail_scanning`). Omit to resolve from `service_lodge_*` → `job_completed_*` on the order service.
- `group_completion_mode` — how “no blocking work left” is evaluated for that gate (default `all_completed`; see §3.1)

---

## 3.1) Multiple auto-tasks per stage (“Application lodged” pattern)

The engine already runs **every** active `stage_change` rule that matches the service + stage. You do **not** need one row to emit several tasks: create **one rule per checklist item**, each with its own `task_template` and `name`, sharing the same:

- `trigger_reference.serviceKey` / `trigger_reference.stageKey` (same stage enter event)
- `rule_group_key` (same string for all rules in the group), e.g. `annual_ro_app_lodged`
- `stage_completion_policy`: set to `activate_target_stage_when_group_tasks_done` (or `advance_stage_when_group_tasks_done`) on **at least one** rule in the group; the engine merges policy from **all** rules sharing the same `rule_group_key` (activate-target wins over advance)
- `group_completion_mode`: set consistently on each rule in the group (see table below)

`dedupe_scope` stays `once_per_order_service` per rule so each checklist line creates at most one open task.

### `group_completion_mode`

| Value | Meaning |
| --- | --- |
| `all_completed` | Default. A task blocks progression until it is **COMPLETED**. **CANCELLED** still blocks (use when cancelled work must be reviewed or redone). |
| `all_closed` | A task is non-blocking when **COMPLETED** or **CANCELLED**. Use when cancelled checklist lines should still allow the stage to advance once nothing is open. |
| `any_completed` | Reserved: the auto-advance hook does **not** advance (future “first completion wins” behaviour). |
| `manual_review` | Reserved: the auto-advance hook **never** advances from task completion; use when progression requires a human decision (e.g. reject paths). |

When the user sets an auto-task to **COMPLETED** or **CANCELLED**, the backend counts other **blocking** auto-tasks for the **same** `order_service_id`, **same** `order_service_stage_id`, and **same** `rule_group_key`. That scope prevents tasks from an earlier relodgement cycle (different stage row / id) from blocking the current stage.

| `stage_completion_policy` | When the group is done |
| --- | --- |
| `advance_stage_when_group_tasks_done` | `applyStageAction(..., 'advance', …)` on the **current active** lodge stage (same as CRM Advance). |
| `activate_target_stage_when_group_tasks_done` | Activates the **Job Completed** stage (`job_completed_*`): uses `completion_target_stage_key` if set, else `service_lodge_*` → `job_completed_*` naming, else the sole `job_completed_*` row on that order service. Typical for recurring services after Application Lodged checklist tasks finish. |

If stage completion fails (missing target stage, cancelled target, etc.), the error is logged and the task still stays completed or cancelled.

**Recurring lodge → job completed (inferred):** When `stage_completion_policy` is still `none` on rules but the active lodge stage (`service_lodge_*` / `application_lodged`) has a matching `job_completed_*` row on the order service, the engine **infers** `activate_target_stage_when_group_tasks_done` automatically after the group is done. Set `rule_group_key` on all checklist rules and apply migration `141_task_automation_activate_target_stage.sql` for explicit DB policy + `completion_target_stage_key`.

### 3.2) Lodge checklist → Job Completed

When the last **automation checklist** task on an order service line is set to **COMPLETED** or **CANCELLED** via `PATCH /api/v1/tasks/:id/status`, `order-service-lodge-completion.service.js` activates the matching **Job Completed** stage if:

1. The order service’s active stage is Application Lodge (`service_lodge_*`).
2. No other open checklist tasks remain (`source = auto` or `automation_rule_id` on that `order_service_id`).

Order-form review tasks do not count toward this gate. Optional body field when completing a checklist task on a multi-line order:

```json
{ "status": "COMPLETED", "order_service_id": 762 }
```

Apply migration `142_tasks_backfill_order_service_id.sql` for legacy tasks missing `order_service_id`.

**Virtual office (`service_type: virtual_office`):** Portal sends `service_details` (Silver / Gold / Bronze package label, call divert, answered-call email, secretarial RO flag) plus `directors`, `beneficial_owners`, and `corporate_shareholder`. Normalised meta keeps `service_details.package_tier` (`silver` | `gold` | `bronze`) and `subtotal_piped` for order pricing.

---

## 4) APIs for FE

Base route group:

- `/api/v1/tasks/automation/...`

All APIs are protected by auth + RBAC (`TASKS` section).

### 4.1 List rules

`GET /api/v1/tasks/automation/rules?page=1&limit=50`

Response shape:

```json
{
  "status": 200,
  "message": "Task automation rules retrieved successfully",
  "data": {
    "items": [
      {
        "id": "1",
        "name": "VIF follow up",
        "triggerType": "stage_change",
        "triggerReference": { "serviceKey": "company_formation", "stageKey": "vif_required" },
        "conditionsJson": {},
        "taskTemplate": {
          "title": "VIF Follow Up - {{order_code}}",
          "description": "Review VIF docs for {{client_name}}."
        },
        "assignToLogic": { "type": "service_or_order_assignee" },
        "dueInDays": 2,
        "taskCreateStrategy": "delayed",
        "delayValue": 2,
        "delayUnit": "days",
        "autoCloseOnStageChange": true,
        "dedupeScope": "once_per_order_service",
        "taskTypeLabel": "Follow-up",
        "activityTypeLabel": "To-Do",
        "isActive": true,
        "ruleGroupKey": "annual_ro_stage6",
        "stageCompletionPolicy": "advance_stage_when_group_tasks_done",
        "groupCompletionMode": "all_completed",
        "createdAt": "2026-05-07T06:30:00.000Z",
        "updatedAt": "2026-05-07T06:30:00.000Z"
      }
    ],
    "total": 1,
    "page": 1,
    "limit": 50,
    "totalPages": 1
  }
}
```

### 4.2 Create rule

`POST /api/v1/tasks/automation/rules`

Payload example:

```json
{
  "name": "VIF follow up",
  "trigger_type": "stage_change",
  "trigger_reference": {
    "serviceKey": "company_formation",
    "stageKey": "vif_required"
  },
  "conditions_json": {
    "and": [
      { "field": "serviceKey", "operator": "equals", "value": "company_formation" },
      { "field": "stageKey", "operator": "equals", "value": "vif_required" }
    ]
  },
  "task_template": {
    "title": "VIF Follow Up - {{order_code}}",
    "description": "Review VIF docs for {{client_name}}."
  },
  "assign_to_logic": {
    "type": "service_or_order_assignee"
  },
  "due_in_days": 2,
  "task_create_strategy": "delayed",
  "delay_value": 2,
  "delay_unit": "days",
  "auto_close_on_stage_change": true,
  "dedupe_scope": "once_per_order_service",
  "task_type_label": "Follow-up",
  "activity_type_label": "To-Do",
  "is_active": true,
  "rule_group_key": "annual_ro_stage6",
  "stage_completion_policy": "activate_target_stage_when_group_tasks_done",
  "completion_target_stage_key": "job_completed_mail_scanning",
  "group_completion_mode": "all_completed"
}
```

Response:

```json
{
  "status": 201,
  "message": "Task automation rule created successfully",
  "data": { "...rule row mapped fields..." : "..." }
}
```

### 4.3 Update rule

`PATCH /api/v1/tasks/automation/rules/:id`

Payload can include any editable subset, for example:

```json
{
  "is_active": false,
  "delay_value": 1,
  "delay_unit": "hours"
}
```

Response:

```json
{
  "status": 200,
  "message": "Task automation rule updated successfully",
  "data": { "...updated rule..." : "..." }
}
```

### 4.4 Template suggestion (for FE rule builder UX)

For **company formation**, suggestions only exist for keys defined under `company_formation` in the backend (e.g. `vif_required`, `returned_cro_company`).

For **ongoing / recurring `service_key` values** that have built-in suggestions (named secretary, RO, CoSec, branch, UK, VO, mail, etc.):

- **`application_lodged`** — service-specific internal-admin checklist (automation tasks are mainly aimed at this stage).
- Other workflow stages use **shared** copy when the CRM `stage_key` matches your template, for example: `aml_sent`, `aml_received`, `request_missing_info`, `docs_sent_to_client`, `docs_received_from_client`, `returned`, `application_relodged`, `service_activated`. These must match `service_stage_template_steps.stage_key` in the database (adjust keys there or in this endpoint if they differ).

Example (ongoing, shared hint):

`GET /api/v1/tasks/automation/template-suggestion?service_key=named_secretary_only&stage_key=docs_sent_to_client`

```json
{
  "status": 200,
  "message": "Task automation template suggestion retrieved successfully",
  "data": {
    "serviceKey": "named_secretary_only",
    "stageKey": "docs_sent_to_client",
    "suggestion": {
      "title": "Docs sent to client — {{order_code}}",
      "description": "Engagement letter and signature pack sent. Email content may include a dynamic document list plus optional talking points (e.g. RBO, annual return, s.137 bond, PPSN/RBO/IPN, forwarding address). Follow reminder policy."
    }
  }
}
```

Formation example:

`GET /api/v1/tasks/automation/template-suggestion?service_key=company_formation&stage_key=vif_required`

```json
{
  "status": 200,
  "message": "Task automation template suggestion retrieved successfully",
  "data": {
    "serviceKey": "company_formation",
    "stageKey": "vif_required",
    "suggestion": {
      "title": "VIF Follow Up - {{order_code}}",
      "description": "Review VIF docs for {{client_name}}."
    }
  }
}
```

---

## 5) Conditions format

### 5.1 Legacy key-value (still supported)

```json
{
  "serviceKey": "company_formation",
  "stageKey": "vif_required"
}
```

### 5.2 DSL format (recommended)

```json
{
  "and": [
    { "field": "serviceKey", "operator": "equals", "value": "company_formation" },
    { "field": "stageKey", "operator": "equals", "value": "vif_required" },
    { "field": "orderAssignedToUserId", "operator": "is_null" }
  ]
}
```

Supported operators:

- `equals`
- `not_equals`
- `is_null`
- `contains`
- `greater_than`
- `less_than`
- `in`

---

## 6) Assign-to logic options

`assign_to_logic.type` supports:

- `user` (with `userId`)
- `order_assignee`
- `service_assignee`
- `service_or_order_assignee` (service assignee first, fallback order assignee)
- `none` (unassigned task)

Examples:

```json
{ "type": "user", "userId": 40 }
```

```json
{ "type": "service_or_order_assignee" }
```

---

## 7) Task timing behavior

### Immediate

- `task_create_strategy = immediate`
- task created during automation run

### Delayed

- `task_create_strategy = delayed`
- `delay_value` + `delay_unit` define delay
- job is queued on BullMQ
- worker consumes later and creates task

Important:

- `due_in_days` controls task `end_at` calculation
- `delay_*` controls **when to create** task

---

## 8) Dedupe and lifecycle behavior

- `dedupe_scope = once_per_order_service`:
  one open auto task per rule per order service
- `dedupe_scope = once_per_order`:
  one open auto task per rule per order
- `dedupe_scope = none`:
  allow repeats

If `auto_close_on_stage_change = true`:

- older open auto tasks for same rule + order service are set to `COMPLETED` before next create/queue

---

## 9) FE implementation guide

## 9.1 Rule List page

- call `GET /tasks/automation/rules`
- show columns:
  - `name`, `triggerType`
  - `service/stage` from `triggerReference`
  - `taskCreateStrategy` + delay
  - `assignToLogic.type`
  - `isActive`
  - `updatedAt`

## 9.2 Rule Create/Edit form

Suggested form sections:

1. **Trigger**
   - Trigger Type
   - Service Key
   - Stage Key
2. **Conditions**
   - basic builder (AND/OR rows)
3. **Task**
   - Title template
   - Description template
   - Assign-to strategy
   - Due in days
4. **Timing**
   - Immediate / Delayed
   - if delayed: delay value + unit
5. **Lifecycle**
   - dedupe scope
   - auto-close on stage change

## 9.3 Template suggestion UX

When service/stage selected:

- call `/tasks/automation/template-suggestion`
- prefill title/description
- allow admin to edit before save

## 9.4 Task list FE display

Use existing task list API response fields:

- `source` (`manual` / `auto`)
- `automationRuleId`
- `orderServiceId`
- `orderServiceStageId`

Recommended FE badges:

- Source badge (`Auto` / `Manual`)
- Rule ID chip for auto tasks

---

## 10) `.env` fields

These are the key envs for Auto Task queue/worker.

### 10.1 Common required (both local and production)

```env
# Redis connectivity (BullMQ uses this)
REDIS_URL=redis://127.0.0.1:6379
# OR use host/port style:
# REDIS_HOST=127.0.0.1
# REDIS_PORT=6379
# REDIS_PASSWORD=
# REDIS_USERNAME=
```

```env
# Task automation worker toggle
ENABLE_TASK_AUTOMATION_WORKER=true
```

### 10.2 Optional tuning

```env
TASK_AUTOMATION_WORKER_CONCURRENCY=5
TASK_AUTOMATION_JOB_ATTEMPTS=5
TASK_AUTOMATION_JOB_BACKOFF_MS=5000
TASK_AUTOMATION_REMOVE_ON_COMPLETE=5000
TASK_AUTOMATION_REMOVE_ON_FAIL=20000
```

### 10.3 Suggested Local values

```env
REDIS_URL=redis://127.0.0.1:6379
ENABLE_TASK_AUTOMATION_WORKER=true
TASK_AUTOMATION_WORKER_CONCURRENCY=3
TASK_AUTOMATION_JOB_ATTEMPTS=3
TASK_AUTOMATION_JOB_BACKOFF_MS=3000
TASK_AUTOMATION_REMOVE_ON_COMPLETE=1000
TASK_AUTOMATION_REMOVE_ON_FAIL=2000
```

### 10.4 Suggested Production values

```env
REDIS_URL=redis://:<password>@<redis-host>:6379
ENABLE_TASK_AUTOMATION_WORKER=true
TASK_AUTOMATION_WORKER_CONCURRENCY=10
TASK_AUTOMATION_JOB_ATTEMPTS=6
TASK_AUTOMATION_JOB_BACKOFF_MS=5000
TASK_AUTOMATION_REMOVE_ON_COMPLETE=5000
TASK_AUTOMATION_REMOVE_ON_FAIL=20000
```

If you run API and workers in separate processes:

- API process: `ENABLE_TASK_AUTOMATION_WORKER=false`
- Worker process: `ENABLE_TASK_AUTOMATION_WORKER=true`

Both must use same Redis.

---

## 11) Rule payload quick reference

Minimal immediate rule:

```json
{
  "name": "Stage follow-up",
  "trigger_type": "stage_change",
  "trigger_reference": { "stageKey": "vif_required" },
  "task_template": { "title": "Follow-up - {{order_code}}", "description": "" },
  "assign_to_logic": { "type": "service_or_order_assignee" },
  "is_active": true
}
```

Delayed rule:

```json
{
  "name": "No response reminder",
  "trigger_type": "stage_change",
  "trigger_reference": { "stageKey": "awaiting_client_docs" },
  "task_template": { "title": "Reminder - {{order_code}}", "description": "No response from {{client_name}}" },
  "assign_to_logic": { "type": "service_assignee" },
  "task_create_strategy": "delayed",
  "delay_value": 24,
  "delay_unit": "hours",
  "due_in_days": 2,
  "dedupe_scope": "once_per_order_service",
  "auto_close_on_stage_change": true,
  "is_active": true
}
```

---

## 12) Migration checklist

Before using automation in FE:

1. run DB migrations up to:
   - `122_task_automation.sql`
   - `123_task_automation_rule_timing_and_lifecycle.sql`
2. ensure Redis is reachable
3. ensure worker is enabled where needed
4. create at least one active rule

