# Lead → Order System Flow

End-to-end documentation for the Company Bureau CRM backend: how a **lead** becomes a **client** with one or more **orders**, including order-form submission, service provisioning, AML deferral, and first-revision onboarding.

**API base path:** `/api/v1`  
**Primary implementation:** `src/modules/leads/`, `src/modules/order-form-requests/`, `src/modules/clients/`, `src/modules/orders/`, `src/modules/aml/`

---

## Table of contents

1. [High-level overview](#1-high-level-overview)
2. [Core data model](#2-core-data-model)
3. [Enquiry status lifecycle](#3-enquiry-status-lifecycle)
4. [Phase 1 — Lead creation](#4-phase-1--lead-creation)
5. [Phase 2 — Send order form](#5-phase-2--send-order-form)
6. [Phase 3 — Order form submission](#6-phase-3--order-form-submission)
7. [Phase 4 — Order & service creation](#7-phase-4--order--service-creation)
8. [Phase 5 — CRM revision & AML onboarding](#8-phase-5--crm-revision--aml-onboarding)
9. [Phase 6 — After the order exists](#9-phase-6--after-the-order-exists)
10. [Alternate entry paths](#10-alternate-entry-paths)
11. [API reference (lead → order)](#11-api-reference-lead--order)
12. [Background workers & queues](#12-background-workers--queues)
13. [Environment & feature gates](#13-environment--feature-gates)
14. [Key source files](#14-key-source-files)

---

## 1. High-level overview

```mermaid
flowchart LR
  A[Lead created] --> B[Order form sent]
  B --> C[Client submits form]
  C --> D[Client + Order + Services]
  D --> E[Order status: Not started]
  E --> F[Staff first CRM revision]
  F --> G[AML profile + onboarding email]
  G --> H[Order workflow progresses]
```

### Important design rules

| Rule | Detail |
|------|--------|
| **Lead vs enquiry** | CRM **lead** is the UI record; **enquiry** holds contact, status, assignment, and rating. Lead APIs join both. |
| **When is an order created?** | On **`POST /order-form-requests/submit`** (token or unlinked worker path). **Not** on `POST /leads/:id/convert-to-order`. |
| **When is a client created?** | During order-form submission (or manual convert / manual client create). |
| **AML timing** | New orders set `defer_aml_until_first_order_form_edit = true`. AML + unified onboarding email run on the **first CRM order-form revision** (when services require AML and credentials exist). |
| **Order status gate** | While deferred AML is pending, `recompute_order_status_from_services()` keeps the order at **`not_started`** until first revision sets `aml_synced_after_first_order_form_revision`. |

---

## 2. Core data model

```mermaid
erDiagram
  enquiries ||--o| leads : "enquiry_id"
  leads ||--o| clients : "client_id"
  leads ||--o{ order_form_requests : "lead_id"
  order_form_requests ||--o{ order_form_submissions : "request_id"
  order_form_submissions ||--o{ order_submission_services : "submission_id"
  clients ||--o{ orders : "client_id"
  orders ||--o{ order_services : "order_id"
  order_services ||--o{ order_service_stages : "service_id"
  clients ||--o| aml_profiles : "client_id"
  aml_profiles ||--o{ aml_parties : "profile_id"
  orders ||--o{ order_form_revision_history : "order_id"
```

| Table | Role |
|-------|------|
| `enquiries` | Contact details, `status`, department, assignee, rating, `lead_code` |
| `enquiry_service_mappings` | Service interest selections on the lead |
| `leads` | CRM shell: `enquiry_id`, `lead_stage`, `converted_to_client`, `client_id` |
| `order_form` | Catalog of Gravity Form URLs (admin-managed) |
| `order_form_requests` | Per-send token, `formation_type`, sent/submitted/expired |
| `order_form_submissions` | Immutable `meta_json` snapshots (multiple per lead allowed) |
| `order_form_revision_history` | Audit trail (v0 baseline + staff edits) |
| `order_form_unlinked` | Staging for token-less webhook submits |
| `formation_company_data` | Normalised directors/shareholders/BOs (company formation) |
| `formation_*_data` | Branch, UK, express, readymade, business payloads |
| `clients` | Post-conversion client; AML identity fields |
| `orders` | Header: type, invoice, assignment, AML defer flags, `order_code` |
| `order_services` | Line items (`service_key`, cost, assignee, template) |
| `order_service_stages` | Runtime workflow steps from DB templates |
| `service_stage_templates` | Workflow definitions per service |
| `aml_profiles`, `aml_parties`, `aml_idv_sessions` | AML HQ orchestration |
| `recurring_services` | Ongoing subscriptions from order lines |
| `tasks` | Auto-created review task on form submit |

---

## 3. Enquiry status lifecycle

Typical happy path:

```
New Lead → Contacted → Order Form Sent → Converted
```

Additional statuses used in the system:

- `Order Form Received`, `Onboarding Sent`, `Payment Received`
- `Archived`, `Lost Lead`

| Event | Status change |
|-------|----------------|
| Staff sends order form | `Order Form Sent` |
| Client submits order form | `Converted` (automatic) |
| Manual convert API | `Converted` (if prerequisites met) |

**Note:** `POST /leads/:id/convert-to-order` validates that the form was sent and received, links/creates the client, and sets **Converted** — it does **not** create an order row.

---

## 4. Phase 1 — Lead creation

### 4.1 Manual creation (CRM staff)

**API:** `POST /api/v1/leads/create`  
**Service:** `src/modules/leads/lead.service.js` → `createManual()`

1. Generate `lead_code`
2. Insert `enquiries` (`created_via: 'manual'`, default department `Sales(Default)`)
3. Optional `enquiry_service_mappings` (category / type / sub-service)
4. Insert `leads` (`lead_stage: 'New'`)
5. Log lead activity; notify assignee if set

### 4.2 Email inbox (cron)

**Service:** `src/modules/leads/services/email-lead.service.js`

1. Parse incoming email → create enquiry + lead
2. **Round-robin** assignment (`round-robin-assignment.service.js`)
3. `created_via: 'cron'`; link to email thread when `conversationId` present

### 4.3 Unlinked order form (website without token)

Handled in Phase 6 — worker creates a lead first, then runs the same submission pipeline.

### 4.4 Lead management (ongoing)

| Action | API |
|--------|-----|
| View / update | `GET/PUT /leads/:lead_id` |
| Status | `PUT /leads/:lead_id/status` |
| Rating (A–D) | `PUT /leads/:lead_id/rate` |
| Reassign | `PUT /leads/:lead_id/reassign` |
| Close / lost / DNC | `PUT /leads/:lead_id/close`, `/lead-lost`, `/do-not-contact` |
| Activities | `GET /leads/:lead_id/activities` |
| Send brochure | `POST /leads/:lead_id/send-brochure` |

---

## 5. Phase 2 — Send order form

**API:** `POST /api/v1/leads/:lead_id/send-order-form`  
**Service:** `order-form-request.service.js` → `createAndSendOrderFormRequest()`

```mermaid
sequenceDiagram
  participant Staff
  participant API
  participant DB
  participant Outlook
  participant Client

  Staff->>API: POST send-order-form
  API->>DB: Expire prior active requests (same lead + formation_type)
  API->>DB: INSERT order_form_requests (token, status=sent)
  API->>Outlook: Email with tokenised Gravity links
  API->>DB: enquiry.status = Order Form Sent
  Outlook->>Client: Order form email
```

### Steps

1. Validate lead has email; resolve **formation type** (default `company`)
2. Expire previous active `order_form_requests` for same lead + formation type
3. Generate opaque **token**
4. Create `order_form_requests` row (`status: sent`)
5. Append token to Gravity Form URLs in email body
6. Send via **Outlook delegated mailbox**
7. Set enquiry status → **Order Form Sent**
8. Audit in `sent_order_forms`

### Formation types

| `formation_type` | Primary `service_key` |
|------------------|----------------------|
| `company` | `company_formation` |
| `branch` | `branch_formation` |
| `uk` | `uk_formation` |
| `express` | `express_formation` |
| `readymade` | `readymade_formation` |
| `business` | `business_name_registration` |

Defined in `src/modules/order-form-requests/formation-type.constants.js`.

---

## 6. Phase 3 — Order form submission

**API:** `POST /api/v1/order-form-requests/submit` (public — no auth)  
**Controller:** `order-form-request.controller.js`  
**Pipeline:** `executeOrderFormSubmissionInTransaction()` in `order-form-request.service.js`

### 6.1 Token submission (synchronous 200)

1. Resolve token from body or `Authorization: Bearer`
2. Validate payload (`order-form-request.validation.js`)
3. **Normalize** `meta_json` (`order-form-meta.normalize.js`)
4. `evaluateTokenState()` — reject if invalid / expired / already submitted
5. Resolve effective `formation_type` (payload can override request default)
6. Run submission transaction (Phase 4)
7. **Post-commit:** create static “review order form” task (`triggerOrderSubmitTaskAutomation`)
8. **AML on submit is skipped** when `defer_aml_until_first_order_form_edit` is true (current default for all new orders)

### 6.2 Token-less submission (async 202)

1. Stage row in `order_form_unlinked`
2. Enqueue `orderFormUnlinked` BullMQ job (or inline fallback)
3. Worker: create lead → synthetic request → same `executeOrderFormSubmissionInTransaction()`

### 6.3 Validation highlights

- Token state (not submitted, not expired)
- Express formation: `assertExpressFormationOrderAllowed()` — PA client + reliance letter (or exempt email list)
- Company formation v3 expand: directors, shareholders, beneficial owners, same-as-shareholder expansion
- PA / AML fields from `pa_aml` and `aml_pep` sections

### 6.4 `meta_json` processing

- Normalised to a consistent internal shape per formation type
- Directors, shareholders, beneficial owners mapped for CRM + AML
- Service selections parsed from piped Gravity labels (e.g. `€295.00|29.5`)
- `formation_service` drives formation tier (Standard vs Digital Package) and PDF pack type on orders

---

## 7. Phase 4 — Order & service creation

All steps run inside **one database transaction** in `executeOrderFormSubmissionInTransaction()`.

### 7.1 Sequence

```mermaid
sequenceDiagram
  participant API
  participant DB

  API->>DB: INSERT order_form_submissions
  API->>DB: Extract + INSERT formation_*_data
  API->>DB: Create or link client
  API->>DB: extractServicesFromSubmission()
  API->>DB: Sync enquiry_service_mappings
  API->>DB: Resolve assignment rules
  loop Each order bucket
    API->>DB: INSERT orders + allocate order_code
    API->>DB: SET defer_aml_until_first_order_form_edit = true
    API->>DB: INSERT order_services + stages
    API->>DB: recompute_order_status (→ not_started)
  end
  API->>DB: Mark request submitted; lead/enquiry → Converted
```

### 7.2 Client creation / linking

Lookup order:

1. `clients` by `enquiry_id`
2. Else by normalised email
3. Else **create** with `generateClientCode()`, `client_aml_identity_locked: true`

Client fields from `buildClientDataFromMeta()` + `deriveClientAmlIdentityFromLeadAndMeta()`:

- Company name, contact, email, phone, address
- `client_type` (e.g. Standard Client, PA Client)
- `is_reliance_letter`

PA classification from form `pa_aml` updates `enquiries.lead_type` / reliance flag.

### 7.3 Order header (`buildOrderDataFromMeta`)

Populated from form + extracted company data:

- `order_type`, `company_type`, `engagement_type`
- AML-related flags: `ppsn_available`, `eea_director`, `bond_required`, `corporate_shareholder`
- `company_object`, `total_invoice`, team / assignee
- `order_grouping_mode` (`combined` vs `split_ongoing_orders`)
- `is_digital_pack` — stored column; API can derive display from `formation_service`

### 7.4 Service line extraction (`extractServicesFromSubmission`)

Typical **company formation** order may include:

| Source in form | `service_key` (examples) | `service_type` |
|----------------|---------------------------|----------------|
| Primary formation | `company_formation` | `one_off` |
| Registered office choice | varies by `reg_office_choice` | `ongoing` / `recurring` |
| Company secretary | `named_secretary_only`, `cosec_ro_named_secretary`, etc. | `ongoing` |
| Tax / VAT | `tax_registration_aos` | `one_off` |
| Bank account, IPN, virtual office, RBO | respective keys | varies |
| Additional one-off AOS | e.g. `voluntary_strike_off_aos` | `one_off` |
| Standalone ongoing form | from `meta_json.service_type` | `ongoing` |

### 7.5 Per `order_service` provisioning (`createOrderFormSubmissionServiceLines`)

For each line:

1. Resolve `service_stage_templates` (fallback to `company_formation` template when needed)
2. Apply **stage visibility** rules:
   - Company formation: VIF/IPN stages, seal stages, physical pack (`company-formation-stage-visibility.js`)
   - Ongoing / strike-off: respective visibility modules
3. Insert `order_service_stages` from template steps
4. **Ongoing/recurring** → `recurring_services` + `ongoing_service_form_snapshots`
5. **Additional one-off AOS** → `additional_one_off_service_snapshots`; may create `service_portfolios`
6. Per-line assignee from **assignment rules** or lead defaults (`assignment-rule.service.js`)

### 7.6 Order grouping

- **`combined`:** one order with all services
- **`split_ongoing_orders`:** root order + child order(s) for ongoing lines; `parent_order_id` links children

### 7.7 Post-submit automation

- **Task:** `createStaticOrderFormSubmitReviewTask` — “review order form” for assignee (retries after 20s if assignee missing)
- **Activities:** client `order_created`, lead `stage_update` → Converted
- **AML:** intentionally **not** scheduled at submit when defer flag is set

---

## 8. Phase 5 — CRM revision & AML onboarding

### 8.1 Staff edits order form

**API:** `POST /api/v1/leads/:lead_id/order-form-revision?formation_type=company`  
**Service:** `updateOrderFormRevisionForLead()` → `executeOrderFormRevisionInTransaction()`

**Blocked when:**

- `order_form_summary_locked` on order
- Any `order_service` is `completed`

**Steps:**

1. Load latest submitted `order_form_request`
2. Deep-merge incoming `meta_json` with latest submission (`deepMergeOrderFormMeta`)
3. Bump `form_version` (e.g. v1 → v1.1 → v2)
4. On **first revision** (`revision_number === 1`): snapshot **v0 baseline** in `order_form_revision_history`
5. Insert new `order_form_submissions` row
6. Update `formation_*_data`, patch client, reconcile `order_services` (activate/deactivate lines, costs)
7. Record revision in `order_form_revision_history`
8. `recomputeOrderStatusFromServices()`
9. Set `orders.aml_synced_after_first_order_form_revision = true` (one-time gate)
10. If first revision + AML required + credentials → trigger AML ensure (below)

### 8.2 First-revision AML trigger

Conditions (`triggerFirstRevisionAml`):

- `isFirstRevision === true`
- `aml_synced_after_first_order_form_revision` was not already true
- At least one submission service uses a template with `requires_aml = true` (`submissionServicesRequireAmlProfile`)

Execution:

- `setImmediate` → `amlOrchestration.ensureAmlProfileForClient(clientId, context)`
- `source: 'order_form_first_revision'`
- Runs in API process (not dependent on BullMQ for this path)

### 8.3 AML orchestration (`ensureAmlProfileForClient`)

**File:** `src/modules/aml/aml-orchestration.service.js`

```mermaid
flowchart TD
  A[ensureAmlProfileForClient] --> B[Load/create aml_profiles]
  B --> C[Create AML HQ client if missing]
  C --> D[Create parties: director, shareholder, UBO]
  D --> E[Create IDV sessions]
  E --> F[Ensure questionnaire + risk assessment]
  F --> G{Unified onboarding eligible?}
  G -->|Yes| H[sendUnifiedAmlClientOnboardingEmail via SES]
  G -->|No| I[Skip email]
  H --> J[recomputeProfileStatus + order status]
```

**Parties created on AML HQ:**

- Directors (`clientPartyType: director`)
- Shareholders (`clientPartyType: shareholder`)
- Beneficial owners (`clientPartyType: beneficial_owner` on AML HQ; stored locally as `ubo`)

**Unified onboarding email sections** (conditional):

| Section | When included |
|---------|----------------|
| CDD questionnaire / assessment link | Default AML path |
| IDV links | Natural persons; skipped for PA + reliance |
| VIF (Verification of Identity Form) | Director lacks PPS/RBO/IPN + VIF service ordered |
| Corporate shareholder letter | Corporate shareholder on form |
| Reliance letter | PA client with reliance letter |

Preview API: `GET /clients/:id/aml/onboarding-email/preview?aml=&asm=&vif=&corp=&rel=`

### 8.4 Order status after first revision

Once `aml_synced_after_first_order_form_revision` is set, the AML defer gate is cleared and `recompute_order_status_from_services()` can advance the order beyond **`not_started`** as services progress.

---

## 9. Phase 6 — After the order exists

### 9.1 Order APIs

| API | Purpose |
|-----|---------|
| `GET /orders/:order_id` | Order header + embedded services; `pdfPackSentType` from `formation_service` |
| `GET /orders/:order_id/services` | Service lines |
| `GET /orders/client/:client_id` | All orders for client |
| `PATCH /orders/services/:service_id/stages/:stage_id` | Advance workflow stage |
| `POST /orders/services/:service_id/assign` | Assign service |

### 9.2 PDF pack type (company formation)

On `GET /orders/:id`:

- `formation_service` containing **Digital Package** → `isDigitalPack: true`, `pdfPackSentType: "PDF Pack Sent- Digital"`
- **Standard (A1)** or other non-digital → `isDigitalPack: false`, `pdfPackSentType: "PDF Pack Sent- Standard"`
- Source: latest revision `meta_json_snapshot.formation_service`, else `order_services.raw_source_json`

### 9.3 Client APIs (post-conversion)

| API | Purpose |
|-----|---------|
| `GET /clients/:client_id` | Client + directors/shareholders/beneficial owners |
| `PUT /clients/:client_id` | Update client |
| `POST /clients/:client_id/aml/sync` | Manual AML sync |
| `POST /clients/:client_id/aml/onboarding-email/send` | Resend onboarding email |

### 9.4 Revision history

`GET /leads/:lead_id/order-form-revision-history` — each item includes `metaJsonSnapshot`, `servicesSnapshot`, `revisionNumber`, `isFirstRevision`.

### 9.5 Document generation, emails, integrations

Post-order workflow uses:

- **Order service stage emails** (`order-service-stage-email.service.js`)
- **Document generation** (`document-generation.service.js`) — uses latest revision snapshot
- **Integrations:** CRO, DocuSign, Xero, Diligent, Search4Less, telephony (separate route modules under `src/integrations/`)

---

## 10. Alternate entry paths

### 10.1 Manual convert (no new order)

```
POST /leads/:lead_id/convert-to-order
```

Prerequisites:

1. Order form **sent** (status or `order_form_requests` / `sent_order_forms`)
2. Order form **received** (status or `order_form_submissions`)

Result: **Converted** + client linked. Order must already exist from submit.

### 10.2 Standalone ongoing order form

Client submits a form where `meta_json.service_type` is an ongoing service key (not full formation). Creates client + order with ongoing line(s); formation extraction may be skipped.

### 10.3 Additional one-off (AOS) on existing client

Voluntary strike-off and similar products can attach to portfolio / order via dedicated AOS utilities (`additional-one-off-aos.util.js`).

### 10.4 Email lead → brochure → order form

```
Cron email lead → Staff nurture → send-brochure → send-order-form → submit
```

---

## 11. API reference (lead → order)

### Leads (`/api/v1/leads`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/create` | Yes | Manual lead |
| GET | `/list`, `/search`, `/kpi` | Yes | Lists / metrics |
| GET | `/:lead_id` | Yes | Detail |
| PUT | `/:lead_id` | Yes | Update |
| PUT | `/:lead_id/status` | Yes | Enquiry status |
| PUT | `/:lead_id/reassign` | Yes | Reassign |
| POST | `/:lead_id/send-order-form` | Yes | Token + email |
| POST | `/:lead_id/order-form-revision` | Yes | CRM edit → first revision AML |
| GET | `/:lead_id/order-form-revision-history` | Yes | Audit |
| GET | `/:lead_id/order-form-summary` | Yes | Submitted summary |
| POST | `/:lead_id/convert-to-order` | Yes | Convert status only |
| POST | `/:lead_id/send-brochure` | Yes | Brochure email |

### Order form (`/api/v1/order-form-requests`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/submit` | **No** | Gravity webhook / client submit |

### Clients (`/api/v1/clients`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/create` | Manual client (no order) |
| GET | `/:client_id` | Detail with officers |
| POST | `/:client_id/aml/sync` | Manual AML |
| GET | `/:client_id/aml/onboarding-email/preview` | Email section preview |

### Orders (`/api/v1/orders`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/:order_id` | Order + services |
| GET | `/client/:client_id` | Orders by client |

---

## 12. Background workers & queues

| Queue | Worker | Job | When |
|-------|--------|-----|------|
| `orderFormUnlinked` | `workers/order-form-unlinked.worker.js` | `process-unlinked` | Token-less submit |
| `amlOrchestration` | `workers/aml.worker.js` | `ensure-profile` | Legacy / manual schedule (first revision uses inline ensure) |
| `taskAutomation` | `workers/task-automation.worker.js` | `create-task` | Stage-triggered automation |
| `emailCampaign` | `workers/email-campaign.worker.js` | campaign sends | When campaign worker enabled |

**Crons** (`server.js`): email lead processor, order form expiry, AML onboarding reminders, etc.

**Bull Board:** `BULL_BOARD_ENABLED=true` → `/api/v1/admin/queues`

---

## 13. Environment & feature gates

### AML HQ (`config/aml-hq-credentials.js`)

| Variable | Effect |
|----------|--------|
| `AML_USERNAME`, `AML_PASSWORD` | Required for AML; gates first-revision trigger |
| `AML_API_URL`, `AML_WEB_URL` | AML HQ endpoints |
| `AML_UNIFIED_CLIENT_ONBOARDING_EMAIL` | Default `true` — CRM unified onboarding email |
| `AML_POST_SUBMIT_SYNC_ENABLED` | Submit-time AML schedule (skipped when defer flag set) |
| `AML_TOKEN_ENCRYPTION_KEY` | Encrypt stored AML tokens (required in production) |
| `AML_IDV_SEND_EMAIL_VIA_HQ` | IDV email via AML HQ vs CRM-only |
| `AML_DEFAULT_JURISDICTION` | Default `IE` |

### Workers

| Variable | Effect |
|----------|--------|
| `ENABLE_AML_WORKER` | AML BullMQ worker |
| `ENABLE_ORDER_FORM_UNLINKED_WORKER` | Unlinked form worker |
| `ENABLE_TASK_AUTOMATION_WORKER` | Task automation worker |
| `*_QUEUE_FALLBACK_INLINE` | Run inline if enqueue fails |

### Email

| Variable | Effect |
|----------|--------|
| Outlook delegated mailbox config | Order form send, brochures |
| `SES_FROM_EMAIL` + AWS | Unified AML onboarding email |

---

## 14. Key source files

| Area | Path |
|------|------|
| Route registry | `src/routes.js` |
| Lead logic | `src/modules/leads/lead.service.js` |
| Order form pipeline | `src/modules/order-form-requests/order-form-request.service.js` |
| Meta normalisation | `src/modules/order-form-requests/order-form-meta.normalize.js` |
| Validation | `src/modules/order-form-requests/order-form-request.validation.js` |
| Formation visibility | `src/modules/order-form-requests/company-formation-stage-visibility.js` |
| Order reads / workflow | `src/modules/orders/order.service.js` |
| AML orchestration | `src/modules/aml/aml-orchestration.service.js` |
| Onboarding email builder | `src/modules/aml/aml-formation-onboarding-email.builder.js` |
| Client layer | `src/modules/clients/client.service.js` |
| Assignment rules | `src/modules/assignment-rules/assignment-rule.service.js` |
| Server boot | `src/server.js` |

---

## End-to-end happy path (checklist)

- [ ] `POST /leads/create` — lead + enquiry exist
- [ ] `POST /leads/:id/send-order-form` — token emailed; status **Order Form Sent**
- [ ] Client completes Gravity form → `POST /order-form-requests/submit`
- [ ] System creates: **client**, **order(s)**, **order_services**, **stages**; status **Converted**; order **not_started**
- [ ] Staff reviews auto-created task
- [ ] `POST /leads/:id/order-form-revision` (first edit) — revision history, services updated
- [ ] AML: profile, parties, IDV, questionnaire; **unified onboarding email** sent
- [ ] Order workflow progresses via stage updates on `/orders/...`

---

*Last updated: reflects codebase behaviour including deferred AML until first CRM revision, unified onboarding email, beneficial-owner party creation, and `formation_service`-based PDF pack mapping.*

**PA Client Portal:** see [`PA_CLIENT_PORTAL_ARCHITECTURE.md`](./PA_CLIENT_PORTAL_ARCHITECTURE.md) for the separate PA dashboard layer (`pa_client_id`) on top of this flow.
