# Outlook / Microsoft Graph Integration — Technical Review

**Document purpose:** Explain how Outlook email is implemented in the Company Bureau CRM backend, GDPR/storage posture, and the **hybrid snapshot + Graph reference** architecture now implemented.

**Last updated:** After migration `134_incoming_emails_hybrid_snapshot.sql` and related services.

---

## Implementation status (production refactor)

| Area | Status |
|------|--------|
| **Hybrid storage** (`body_snapshot` + `body_preview`, `body` cleared) | Implemented |
| **Lead parse at sync** (`parsed_lead_snapshot` JSONB) | Implemented |
| **CRM thread fallback** (snapshot without Outlook login) | Implemented |
| **Live Graph body** (`GET .../messages/:email_id/full-body`, `?full_body=true` on thread messages) | Implemented |
| **Attachments** (metadata + Graph stream) | Unchanged (correct) |
| **Socket.IO** `email:new` event | Implemented (`email.socket.js`) |
| **Graph webhooks** | Implemented (optional: `ENABLE_OUTLOOK_WEBHOOKS=true` + `OUTLOOK_WEBHOOK_BASE_URL`) |
| **Retention cron** | Implemented (weekly; `ENABLE_EMAIL_RETENTION_CRON`) |
| **Cron polling fallback** | Unchanged (2/4/6 min) |

### New / updated env vars

| Variable | Purpose |
|----------|---------|
| `OUTLOOK_WEBHOOK_BASE_URL` | Public API base URL for Graph subscription callback (e.g. `https://api.companybureau.ie`) |
| `ENABLE_OUTLOOK_WEBHOOKS` | `true` to renew/create Graph inbox subscriptions daily |
| `OUTLOOK_WEBHOOK_CLIENT_STATE_SECRET` | HMAC secret for webhook validation (defaults to client secret) |
| `ENABLE_EMAIL_RETENTION_CRON` | `false` to disable weekly snapshot purge |
| `EMAIL_RETENTION_SNAPSHOT_MONTHS` | Trim previews after N months (default 6) |
| `EMAIL_RETENTION_PURGE_MONTHS` | Drop `body_snapshot` after N months (default 12) |

### Run migration

Apply `src/database/migrations/134_incoming_emails_hybrid_snapshot.sql` (truncates legacy `body` column values on existing rows).

---

---

## 1. Direct answers to your questions

### 1.1 Do we store the full mail body today (per user login)?

**Yes — for every message that is synced into PostgreSQL.**

| Source | What gets stored | Whose mailbox |
|--------|------------------|---------------|
| **SYSTEM lead inbox** (`OUTLOOK_LEAD_INBOX_EMAIL`) | Full `body` (HTML or plain from Graph `body.content`) + `body_preview` (max 500 chars) | Shared lead inbox (app credentials or delegated token if same address exists in `outlook_mailboxes`) |
| **Staff mailboxes** (`outlook_mailboxes`, PERSONAL/SHARED) | Same: full `body` + `body_preview` | Per connected CRM user (`user_id` on `outlook_mailboxes`) |
| **Outbound CRM sends** (client thread, order stage email, thread reply) | Reply/send text stored again in `incoming_emails.body` when persisting outbound rows | Delegated mailbox used to send |

**Table:** `incoming_emails.body` (`TEXT`) — see migration `003_incoming_emails.sql` and inserts in `incoming-email.repository.js`.

**What is *not* stored as full body:**

- **Outlook Inbox UI (folder list):** Graph returns metadata only (`bodyPreview`, subject, from, etc.) — see `listFolderMessagesWithToken` in `outlook.service.js`.
- **Outlook single-message view:** Loaded **live from Graph** via `GET /api/v1/outlook-mail/mailboxes/:mailboxId/messages/:messageId` → `getMessageWithToken` — not read from DB unless the message was never opened through that endpoint.

So storage is **per synced message / per mailbox**, tied to the CRM user who connected a PERSONAL mailbox (or shared SYSTEM inbox), not a separate “body table per login session.”

---

### 1.2 GDPR and database size — is this a concern?

**Yes, it is a valid concern with the current design.**

| Risk | Current state |
|------|----------------|
| **Personal data in DB** | Full email bodies can contain names, emails, phone numbers, company details, signatures, forwarded chains — typical GDPR “personal data.” |
| **No email retention policy in code** | No cron or job purges old `incoming_emails` rows or redacts `body`. (Notification cleanup is 90 days for `notifications` only.) |
| **DB growth** | Each message stores full HTML/text. High-volume inboxes (SYSTEM + many staff mailboxes × years) can grow to **GB-scale** on `incoming_emails` alone, plus indexes used for search (`ILIKE` on `body`). |
| **Lawful basis / minimization** | Storing full bodies when CRM thread UI could read from Graph (already done for Outlook-mail detail) may exceed “data minimization” unless documented retention and purpose are clear. |

**What already helps (partially):**

- `body_preview` capped at **500** characters in sync code (`staff-mail-fetcher.js`, `email-lead.service.js`).
- **Attachments are not stored as binaries** in Postgres (metadata + Graph IDs only) — see §3.

**What does not help:**

- Full `body` is still persisted for sync, lead automation parsing, CRM thread history, and DB-side search.

---

### 1.3 Can we run the current flow without saving the mail body (reference only)? Are attachments still workable?

**Yes — it is technically possible**, and **attachments already follow a reference model**. The change is **moderate-to-large** because several features **assume `incoming_emails.body` is populated**.

| Capability | Works today without DB body? | Notes |
|------------|------------------------------|-------|
| Outlook folder list / open message | **Yes** | Already Graph-first for mail UI. |
| Attachment download | **Yes** | Already uses `message_graph_id` + `attachment_graph_id` → Graph `$value` stream (`attachment.service.js`). |
| Assign email to Lead/Client/Order | **Mostly** | Needs `conversation_id`, `message_graph_id`, `mailbox_email` — already stored. |
| CRM thread list (metadata) | **Yes** | Subject, from, dates, direction. |
| CRM thread message **body** display | **No (today)** | `GET /threads/:threadId/messages` returns `incoming_emails.body` from DB. Would need on-demand Graph fetch or lazy cache. |
| CRM thread **search** (`ILIKE` on body) | **No (today)** | `incomingEmailRepo.searchByThreadIds` searches `body` and `body_preview` in DB. Would need Graph search scoped to thread or search preview only. |
| **Create lead from email** (parse body) | **No (today)** | `buildLeadPayloadFromEmail` → `parseEmailBody(email.body)`. Would need fetch from Graph at suggest-time or store parsed fields only. |
| **Auto lead from SYSTEM inbox** | **No (today)** | `email-lead.service.js` / `email-parser.service.js` parse stored `body` when creating enquiry/lead. |
| Outbound history on client/order thread | **Partial** | Outbound row stores sent `body` in DB; could store preview only + Graph id after send. |

**Conclusion:** Reference-only is **aligned with how attachments already work**. Bodies are the main gap. A phased migration can avoid breaking Outlook-mail UI; CRM threads, lead automation, and search need explicit refactors.

---

## 2. High-level architecture (existing flow)

```mermaid
flowchart TB
  subgraph auth [Authentication]
    App[MSAL client credentials<br/>outlook.auth.js]
    OAuth[Delegated OAuth per user<br/>outlook-oauth.service.js]
    MB[(outlook_mailboxes<br/>refresh_token, user_id)]
    OAuth --> MB
  end

  subgraph sync [Background sync - polling only]
    C1[Cron every 2 min<br/>SYSTEM inbox fetch]
    C2[Cron every 4 min<br/>Staff mail fetcher]
    C3[Cron every 6 min<br/>Incoming → enquiry/lead]
    C1 --> IE[(incoming_emails)]
    C2 --> IE
    C2 --> EA[(email_attachments<br/>metadata only)]
    C3 --> L[leads / enquiries]
    C3 --> ET[(email_threads)]
  end

  subgraph graph [Microsoft Graph]
    G[Outlook API]
  end

  App --> G
  OAuth --> G
  C1 --> G
  C2 --> G

  subgraph ui [API surfaces]
    OM["/api/v1/outlook-mail<br/>Live Graph inbox"]
    EM["/api/v1/emails<br/>Assign, create-lead, attachments"]
    TH["/api/v1/threads<br/>CRM thread history from DB"]
  end

  OM --> G
  EM --> IE
  EM --> G
  TH --> IE
  TH --> G

  IE --> ET
  ET --> LEAD[LEAD]
  ET --> CLIENT[CLIENT]
  ET --> ORDER[ORDER]
  IE --> LEAD
  IE --> CLIENT
  IE --> ORDER
```

**There are no Graph mail webhooks** in this codebase — sync is **cron polling** only (`email-lead-processor.js`).

---

## 3. Data model (tables and what is stored)

### 3.1 Core tables

| Table | Role |
|-------|------|
| `incoming_emails` | Canonical store for inbound/outbound messages linked to CRM |
| `email_threads` | One row per Graph `conversation_id` + mailbox + entity (LEAD/CLIENT/ORDER) |
| `email_attachments` | **Metadata only** — explicit in migration `020_email_architecture_refactor.sql` |
| `outlook_mailboxes` | Per-user delegated OAuth (`refresh_token`, `mailbox_email`, `user_id`, `last_synced_at`) |
| `system_settings` | `last_email_sync_time`, cron locks |

### 3.2 `incoming_emails` — content-related columns

| Column | Stored today |
|--------|----------------|
| `body` | **Full message body** (Graph `body.content`) |
| `body_preview` | Up to **500** characters |
| `message_graph_id` / `outlook_message_id` | Graph message ID (reference) |
| `conversation_id` | Graph conversation ID (threading) |
| `mailbox_email`, `mailbox_type` | `PERSONAL` \| `SHARED` \| `SYSTEM` |
| `entity_type`, `entity_id` | `LEAD` \| `CLIENT` \| `ORDER` |
| `thread_id` | FK → `email_threads` |
| `direction` | `INBOUND` \| `OUTBOUND` |
| `is_system_generated` | SYSTEM inbox automation path |

Uniqueness: `(message_graph_id, mailbox_email)` when both set.

### 3.3 `email_attachments` — already reference-only

```sql
-- migration 020: metadata only, no binary storage
message_graph_id, attachment_graph_id, file_name, content_type, size, is_inline
```

**Download path:** `attachment.service.js` streams from Graph `GET .../messages/{id}/attachments/{id}/$value` — never S3/DB binary for email attachments.

**Requirement match:** Your attachment goal is **already implemented**. Any body minimization project should **keep** this pattern (IDs + mailbox + token to fetch).

### 3.4 Legacy / unrelated

| Table | Note |
|-------|------|
| `emails` (migration `011`) | Not used by Outlook sync in application code |
| `email_mail_bodies` | Internal HTML **templates** for composed CRM emails — not Graph sync |

---

## 4. Authentication and mailboxes

### 4.1 Two Graph auth modes

| Mode | Code | Use |
|------|------|-----|
| **Application (client credentials)** | `integrations/outlook/outlook.auth.js` | SYSTEM lead inbox fetch when no delegated row exists |
| **Delegated OAuth** | `modules/email/outlook-oauth.service.js` | Staff connect mailbox; send/reply; staff sync |

**Scopes (delegated):** `offline_access`, `User.Read`, `Mail.Read`, `Mail.ReadWrite`.

**Connect flow:**

1. `GET /api/v1/outlook-mail/connect` (authenticated) → Microsoft authorize URL (`state` = user id).
2. `GET /api/v1/outlook-mail/callback` → exchange code → `GET /me` → `outlook_mailboxes.upsert` (`PERSONAL`, refresh token).
3. `getDelegatedAccess(mailboxId, userId)` — refresh token, return access token for handlers.

**Env:** `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID`, `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_REDIRECT_URI`, `OUTLOOK_LEAD_INBOX_EMAIL`, `FRONTEND_URL`.

**Security:** Refresh tokens stored in DB; not logged; `invalid_grant` deactivates mailbox.

### 4.2 SYSTEM vs staff

| Mailbox type | Where defined | Sync job |
|--------------|---------------|----------|
| **SYSTEM** | `OUTLOOK_LEAD_INBOX_EMAIL` (env) | Cron 1 — fetch to `incoming_emails`, `is_system_generated = true` |
| **PERSONAL / SHARED** | `outlook_mailboxes` rows | Staff mail fetcher — per `last_synced_at` |

Staff fetch **does not** create leads/threads automatically; it may **auto-assign** to existing lead/client via `email-assignment.service.tryAutoAssignInboundToLead`.

---

## 5. End-to-end flows (detailed)

### 5.1 Connect staff mailbox

`outlook.controller` / `outlook.routes` → OAuth → `outlook_mailboxes` → redirect to `{FRONTEND_URL}/email/inbox?outlook_connected=1`.

### 5.2 Sync (cron)

| Schedule | Function | Behavior |
|----------|----------|----------|
| Every **2 min** | `emailLeadService.runFetchEmailsToIncomingCycle` | Fetch SYSTEM inbox since `last_email_sync_time`; insert full body + attachment metadata |
| Every **4 min** | `staff-mail-fetcher.run` | All active `outlook_mailboxes`; delegated token; insert full body + attachments; update `last_synced_at` |
| Every **6 min** | `emailLeadService.runIncomingToEnquiryLeadCycle` | Unprocessed SYSTEM rows → parse body → enquiry + lead + thread |

**Fetch batch size:** up to **100** messages per Graph request (`$top`).

### 5.3 Store

`staff-mail-fetcher.js` / `email-lead.service.js`:

```javascript
// body = full Graph body.content (HTML or plain)
body: getBodyContent(msg),
bodyPreview: getBodyPreview(msg, body), // max 500 chars
```

Attachments: `getMessageAttachmentsWithToken` → rows in `email_attachments` (no bytes).

### 5.4 Display — two read models (important)

| UI / API | Body source | Code |
|----------|-------------|------|
| Outlook folder list | Graph (`bodyPreview` only) | `outlook-mail.controller` → `listFolderMessagesWithToken` |
| Outlook open message | **Graph live** (`body` in `$select`) | `getMessage` → `getMessageWithToken` |
| Outlook folder search | **Graph** KQL `$search` | `searchFolderMessagesWithToken` |
| **CRM thread messages** | **PostgreSQL** `incoming_emails.body` | `email-message.service.getMessagesByThreadId` |
| **CRM email search** (lead/client/order) | **PostgreSQL** `ILIKE` on `body` | `incomingEmailRepo.searchByThreadIds` |
| Attachment download | **Graph** stream (IDs from DB) | `attachment.service.streamAttachmentToResponse` |

This split means: **Outlook-mail module can work without DB bodies**; **CRM thread module cannot** without changes.

### 5.5 Link to CRM entities

| Mechanism | Module |
|-----------|--------|
| Auto lead (SYSTEM inbox) | `email-lead.service.js` |
| Auto-assign on staff fetch | `email-assignment.service.tryAutoAssignInboundToLead` |
| Manual assign | `POST /api/v1/emails/:messageId/assign` |
| Create lead suggestion | `POST /api/v1/emails/:messageId/create-lead` → `buildLeadPayloadFromEmail` |
| Assignment badges on folder list | `email-assignment-badges.service` |
| Entity lookup by sender | `GET /outlook-mail/entities/by-email` |
| Client/order outbound + thread | `persist-outlook-client-email.service.js`, `order-service-stage-email.service.js` |
| Lead send from CRM | `lead.service.js` (Graph send; thread persistence varies by path) |

**Thread model:** `email_threads` uses `entity_type` + `entity_id` (`LEAD` / `CLIENT` / `ORDER`); `lead_id` nullable for non-lead threads (migration `092`).

---

## 6. Module map (files to know)

### 6.1 Integrations

| Path | Responsibility |
|------|----------------|
| `src/integrations/outlook/outlook.auth.js` | App-only MSAL token |
| `src/integrations/outlook/outlook.client.js` | Graph HTTP |
| `src/integrations/outlook/outlook.service.js` | Fetch, list, search, send, reply, attachments |
| `src/integrations/outlook/outlook.routes.js` | Health, legacy lead inbox list |

### 6.2 Email module

| Path | Responsibility |
|------|----------------|
| `src/modules/email/outlook-oauth.service.js` | OAuth authorize/refresh |
| `src/modules/email/outlook.controller.js` | OAuth callback → upsert mailbox |
| `src/modules/email/outlook-mailbox.service.js` | List mailboxes, delegated access |
| `src/modules/email/outlook-mail.controller.js` | Inbox UI (Graph-first) |
| `src/modules/email/outlook.routes.js` | `/api/v1/outlook-mail` |
| `src/modules/email/email.controller.js` | create-lead, assign, attachment download |
| `src/modules/email/email.routes.js` | `/api/v1/emails` |
| `src/modules/email/email-assignment.service.js` | Assign thread, build lead payload |
| `src/modules/email/attachment.service.js` | Stream attachment from Graph |

### 6.3 Threads (Lead / Client / Order email history)

| Path | Responsibility |
|------|----------------|
| `src/modules/threads/threads.routes.js` | `/api/v1/threads` |
| `src/modules/threads/services/email-message.service.js` | List/search messages, reply (Graph + DB outbound) |
| `src/modules/threads/services/email-thread.service.js` | Thread list enrichment |
| `src/modules/threads/services/persist-outlook-client-email.service.js` | Send + persist CLIENT thread |
| `src/modules/threads/services/thread-attachment.service.js` | Thread-scoped attachment download |

### 6.4 Lead automation

| Path | Responsibility |
|------|----------------|
| `src/modules/leads/services/email-lead.service.js` | SYSTEM fetch + incoming→lead |
| `src/modules/leads/services/email-parser.service.js` | Parse HTML body for lead fields |
| `src/cron/email-lead-processor.js` | Schedules crons |
| `src/cron/staff-mail-fetcher.js` | Staff mailbox sync |

### 6.5 Other Graph consumers (outbound)

| Path | Uses Outlook for |
|------|------------------|
| `src/modules/leads/lead.service.js` | Send from lead UI |
| `src/modules/email-campaigns/email-campaign.service.js` | Bulk campaigns (BullMQ) |
| `src/modules/orders/order-service-stage-email.service.js` | Stage emails + client thread persist |
| `src/modules/aml/aml-orchestration.service.js` | AML onboarding email |
| `src/modules/order-form-requests/order-form-request.service.js` | Delegated mailbox access |

### 6.6 Repositories

| Path | Table |
|------|-------|
| `src/database/repositories/incoming-email.repository.js` | `incoming_emails` |
| `src/database/repositories/thread.repository.js` | `email_threads` |
| `src/database/repositories/email-attachment.repository.js` | `email_attachments` |
| `src/database/repositories/outlook-mailbox.repository.js` | `outlook_mailboxes` |

---

## 7. How your scenarios map to current behaviour

| # | Scenario | Current handling |
|---|----------|------------------|
| 1 | Full body stored per user? | **Yes** in `incoming_emails.body` for all **synced** messages (SYSTEM + each connected staff mailbox). Outlook-mail **detail view** reads Graph, not DB. |
| 2 | GDPR / DB size | **Risk:** full PII in DB, no purge. Attachments already minimized. |
| 3 | Reference-only bodies | **Possible**; attachments **already** reference-only. CRM threads, lead parser, and DB search need work (below). |

---

## 8. Gap analysis: reference-only vs requirements

| Requirement | Match today | Gap |
|-------------|-------------|-----|
| Store Graph message reference, not full body | **Partial** | IDs stored; **body still duplicated** |
| Small DB footprint | **No** | Full `TEXT` bodies at scale |
| GDPR minimization / retention | **No** | No email retention job |
| Attachments like today (link, stream on open) | **Yes** | Keep `email_attachments` + `attachment.service.js` |
| Outlook inbox UX | **Yes** | Already Graph-first for read |
| CRM thread on Lead/Client/Order | **Depends on DB body** | Refactor message API |
| Create lead from email | **Depends on DB body** | Fetch Graph at parse time or store extracted fields only |
| SYSTEM auto-lead | **Depends on DB body** | Same as above |
| Search in CRM entity email tab | **DB ILIKE on body** | Graph search or preview-only index |
| Assign / badges / threading | **Good** | Uses `conversation_id`, `message_graph_id`, `mailbox_email` |
| Outbound client/order emails in thread | **Stores full sent body** | Could store preview + Graph id only |

---

## 9. Recommended changes (phased, low risk to other modules)

### Phase 0 — Policy & ops (no code or small)

- Define **retention period** for `incoming_emails` (e.g. 12–24 months) and document lawful basis.
- Add **scheduled purge** or archive job (anonymize `body`, keep metadata + Graph ids if mailbox still accessible).
- Document in privacy policy that connected mailboxes sync into CRM DB.

### Phase 1 — Stop writing full body on sync (biggest DB win)

**Files:** `staff-mail-fetcher.js`, `email-lead.service.js` (fetch paths), `incoming-email.repository.js` inserts.

- On insert: set `body = NULL` (or omit), keep `body_preview` (500 chars), `message_graph_id`, headers, `conversation_id`, `mailbox_email`.
- **Attachments:** unchanged (already metadata).

**Impact:**

| Area | Effect |
|------|--------|
| Outlook-mail UI | **None** |
| New CRM thread opens | Need Phase 2 |
| Auto-lead / create-lead | Need Phase 2 or run parser at fetch time once |
| Old rows | Still have full body until purge |

### Phase 2 — Read body on demand for CRM threads

**Files:** `email-message.service.js`, optionally new `email-body-resolver.service.js`.

- `getMessagesByThreadId`: for each message, if `body` null → `getMessageWithToken` using mailbox from row + user's delegated token (or app token for SYSTEM).
- Cache optional: short TTL Redis or one-time fill `body` on first open (still minimization if purge runs).
- **Reply in thread:** already uses Graph; outbound can save **preview only** + `message_graph_id` after send.

**Impact on Leads / Clients / Orders:**

| Module | Risk if Phase 2 done well |
|--------|---------------------------|
| **Leads** | Thread tab works; create-lead uses Graph fetch in `buildLeadPayloadFromEmail` |
| **Clients** | Same via threads + `persist-outlook-client-email` (outbound preview) |
| **Orders** | Stage email thread unchanged structurally; body fetch on view |
| **Lead auto-create cron** | Must fetch body in `processOneSystemRow` or parse at sync once and store **parsed fields** on enquiry |

### Phase 3 — Search without stored body

**Options (pick one):**

1. Search **`body_preview` + subject + from** only in DB (simple, weaker).
2. For assigned threads, call Graph search filtered by `conversationId` (more accurate, more API calls).
3. Elastic/OpenSearch index of previews only (if scale demands).

**Files:** `incoming-email.repository.js` (`searchByThreadIds`), `email-message.service.js` search helpers.

### Phase 4 — Schema hardening (optional)

- Migration: `body` nullable; add `body_storage_policy` enum (`full` \| `preview_only` \| `graph_only`) per row or global setting.
- Consider `parsed_lead_snapshot JSONB` on enquiry for auto-lead path so parser does not need raw HTML forever.

---

## 10. Can changes be made without breaking existing functionality?

| Area | Safe with phased approach? | Notes |
|------|---------------------------|-------|
| **Outlook-mail** (`/outlook-mail`) | **Yes** | Already Graph-first; no dependency on `body` in DB for list/detail. |
| **Attachment download** | **Yes** | No change required. |
| **Email assign / badges** | **Yes** | Uses IDs and conversation, not body. |
| **CRM threads** | **After Phase 2** | Frontend may assume `body` always present — coordinate FE fallback or loading state. |
| **Create lead from email** | **After parser fetch** | One extra Graph call per suggest. |
| **SYSTEM auto-lead cron** | **Requires care** | Must parse at processing time or store structured fields; test Cron 2 heavily. |
| **Email campaigns** | **Low risk** | Send path separate; does not read `incoming_emails.body` for campaigns. |
| **AML / order stage email** | **Low–medium** | Outbound persist can keep preview; thread view needs Phase 2. |
| **Xero / CRO / other modules** | **None** | No dependency on email body storage found. |

**Backward compatibility:** Keep reading `body` when NOT NULL so old rows work during migration.

---

## 11. API quick reference

| Method | Path | Body source |
|--------|------|-------------|
| GET | `/api/v1/outlook-mail/connect` | OAuth start |
| GET | `/api/v1/outlook-mail/callback` | OAuth finish |
| GET | `/api/v1/outlook-mail/mailboxes` | List user mailboxes |
| GET | `/api/v1/outlook-mail/mailboxes/:id/folders/:folder/messages` | Graph |
| GET | `/api/v1/outlook-mail/mailboxes/:id/messages/:messageId` | Graph (full body) |
| POST | `/api/v1/emails/:messageId/assign` | DB + thread |
| POST | `/api/v1/emails/:messageId/create-lead` | DB `body` today |
| GET | `/api/v1/emails/.../attachments/.../download` | Graph stream |
| GET | `/api/v1/threads/:threadId/messages` | DB `body` today |
| POST | `/api/v1/threads/:threadId/reply` | Graph send + DB outbound |

---

## 12. Summary

1. **We do store full email bodies** in `incoming_emails.body` for synced and most persisted outbound mail, per mailbox (staff user or SYSTEM inbox) — not only “on login,” but on **sync and persist**.
2. **GDPR and DB growth are real considerations**; attachments are already handled well (reference + Graph stream).
3. **Reference-only bodies are feasible** and match attachment architecture; implement in phases so **Leads, Clients, and Orders** keep working via thread APIs, parser, and search refactors.
4. **Outlook-mail module already demonstrates** the target pattern (Graph for read). Extending that pattern to CRM threads and lead automation is the main engineering work.

---

## 13. Suggested next steps (product + engineering)

1. Agree retention period and whether CRM thread view may call Graph when user opens a message (latency vs privacy).
2. Implement **Phase 1** on staging; measure row size before/after.
3. Implement **Phase 2** with feature flag `EMAIL_BODY_FROM_GRAPH=true`.
4. Update frontend thread viewer to handle loading/error when Graph token expired (prompt reconnect mailbox).
5. Add purge job and update privacy documentation.

For implementation estimates or a migration branch plan, specify preferred phase (1-only vs full 1–3).
