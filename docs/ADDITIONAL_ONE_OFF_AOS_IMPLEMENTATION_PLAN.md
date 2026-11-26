# Additional One-Off Services (`*_aos`) — Implementation Plan

## 1) Objective

Implement dynamic support for new **Additional One-Off Services** where `service_type` ends with `_aos`, starting with:

- `first_annual_return_filing_aos`
- `full_annual_return_filing_aos`

The design must reuse the existing order-form + workflow engine patterns and avoid regressions in current ongoing/formation flows.

---

## 2) Current foundation to reuse

### 2.1 Service extraction + order line creation already exists

The current order-form pipeline already extracts additional one-off services and materializes them into `order_services` with `service_type = one_off`.

Evidence:

- `order-form` extraction maps additional services like `tax_registration`, `bank_account_setup`, `rbo_filing`, and `first_annual_return` into one-off service lines.
- The service line creator already persists `rawSourceJson` per line and applies stage templates per `service_key`.

### 2.2 Dynamic sub-service category mapping already exists

The existing mapping model already distinguishes categories such as `one_off_service_type`, `ongoing_service_type`, etc. This should be extended, not replaced, for `_aos` keys.

### 2.3 Ongoing snapshot pattern is already proven

`ongoing_service_form_snapshots` provides the exact architectural pattern to replicate for `_aos` payload persistence and normalized fields.

---

## 3) Guiding principles for `_aos`

1. **Suffix contract:** `_aos` suffix is the canonical marker for additional one-off services.
2. **Configuration over branching:** drive behavior through service config registry, not hardcoded `if` chains.
3. **Split raw vs normalized:** store full raw payload JSON + normalized query-friendly columns.
4. **Stage-template compatibility:** use existing `service_stage_templates` / runtime stage tables.
5. **No impact on existing services:** new logic only triggers for `_aos` keys.

---

## 4) Data model proposal

## 4.1 New table A — `additional_one_off_service_snapshots`

Purpose: persist order-form payload + key normalized fields per `order_service_id` (same model as ongoing snapshots).

Suggested columns:

- `id UUID PK`
- `order_service_id UUID UNIQUE NOT NULL` FK `order_services(id)`
- `client_id UUID NOT NULL` FK `clients(id)`
- `order_id UUID NOT NULL` FK `orders(id)`
- `service_key VARCHAR(120) NOT NULL`
- `service_type_input VARCHAR(160)`  -- exact incoming `service_type` (`*_aos`)
- `meta_json JSONB NOT NULL DEFAULT '{}'`

Normalized fields (shared):
- `company_name VARCHAR(500)`
- `contact_email VARCHAR(255)`
- `company_size VARCHAR(500)`
- `changes_since_incorporation BOOLEAN`
- `changes_details TEXT`
- `num_directors INT`
- `directors_json JSONB`

Full-annual-specific:
- `financial_statements_option VARCHAR(600)`
- `financial_statements_pathway VARCHAR(80)`

Audit columns:
- `created_at TIMESTAMPTZ`
- `updated_at TIMESTAMPTZ`

Indexes:
- `(order_service_id)` unique
- `(client_id)`
- `(order_id)`
- `(service_key)`
- optional GIN on `meta_json` for troubleshooting/search

## 4.2 New table B — `one_off_service_portfolios`

Purpose: operational portfolio rows for AR/full-return worklists and dashboard filters.

Suggested columns:

Identity:
- `id UUID PK`
- `order_service_id UUID UNIQUE NOT NULL` FK
- `client_id UUID NOT NULL`
- `order_id UUID NOT NULL`
- `service_key VARCHAR(120) NOT NULL`
- `portfolio_type VARCHAR(60) NOT NULL`  -- `first_annual_return` / `full_annual_return`

Core portfolio fields (from your spreadsheet model):
- `is_paid BOOLEAN`
- `portfolio_status VARCHAR(80)`  -- e.g. SERVICE_ORDERED, ACCOUNTS_PENDING, SIG_DOCS_SENT...
- `company_name VARCHAR(500)`
- `company_number VARCHAR(80)`
- `ard DATE`
- `ard_deadline DATE`
- `invoice_ref VARCHAR(120)`
- `pps_ipn_value VARCHAR(300)`
- `accounts_value VARCHAR(300)`
- `vif_pps_value VARCHAR(300)`
- `notes TEXT`

Control fields:
- `late_flag BOOLEAN DEFAULT false`
- `late_fee_link_sent_at TIMESTAMPTZ`
- `late_fee_paid_confirmed BOOLEAN DEFAULT false`
- `assigned_owner_user_id UUID NULL`
- `owner_team VARCHAR(80)`

Compliance/branching (full annual):
- `audit_exemption_status VARCHAR(30)`  -- yes/no/unknown
- `section_137_status VARCHAR(30)`      -- compliant/non_compliant/unknown
- `accounts_pathway VARCHAR(80)`        -- accounts_ready/dormant/audited_dormant/refer_accountant
- `accounts_ready_at TIMESTAMPTZ`

Audit:
- `created_at TIMESTAMPTZ`
- `updated_at TIMESTAMPTZ`

Indexes:
- `(portfolio_type, portfolio_status)`
- `(ard_deadline)`
- `(late_flag)`
- `(assigned_owner_user_id)`

---

## 5) Service registry design (dynamic)

Introduce a small registry module, e.g. `additional-one-off-service.registry.js`:

```js
{
  first_annual_return_filing_aos: {
    serviceKey: 'first_annual_return_filing_aos',
    normalizedLegacyKey: 'first_annual_return',
    portfolioType: 'first_annual_return',
    ownerDefault: 'ANCA',
    requiresAccountsWorkflow: false,
    stageTemplateKey: 'first_annual_return_filing_aos'
  },
  full_annual_return_filing_aos: {
    serviceKey: 'full_annual_return_filing_aos',
    normalizedLegacyKey: 'full_annual_return',
    portfolioType: 'full_annual_return',
    ownerDefault: 'TARA',
    requiresAccountsWorkflow: true,
    stageTemplateKey: 'full_annual_return_filing_aos'
  }
}
```

Helper rules:
- `isAdditionalOneOffAosKey(serviceType) => serviceType.endsWith('_aos')`
- `resolveAosConfig(serviceType)`
- strict reject unknown `_aos` until added to registry

This is the extension point for your later additional services list.

---

## 6) Ingestion and mapping plan

## 6.1 Order-form extraction (`extractServicesFromSubmission`)

Extend extraction to include new root-level `_aos` standalone order forms and additional-services add-ons.

Payload structures provided should map as:

- root `service_type` keeps exact `_aos`
- service line `serviceKey` = `_aos` key (not stripped)
- `serviceType` remains `one_off`
- `extractedPayload` keeps full body

Director mapping:
- store `directors` array exactly in snapshot JSON
- derive `pps_ipn_value` summary from `directors[].ppsn`

## 6.2 Snapshot upsert

When creating order services, add `_aos` branch similar to ongoing snapshot upsert:

- `additionalOneOffSnapshotRepo.upsertFromOrderService(...)`

## 6.3 Portfolio upsert

For each `_aos` line, create or upsert `one_off_service_portfolios` row with defaults:

- `portfolio_status = 'SERVICE_ORDERED'`
- assign owner based on service config
- copy normalized values from snapshot

---

## 7) Stage workflow plan

Use existing workflow engine (`service_stage_templates`, runtime stage rows), but seed new templates.

## 7.1 First Annual Return (`first_annual_return_filing_aos`)

Seed stages:

1. `service_ordered`
2. `sig_docs_sent`
3. `sig_docs_received`
4. `submitted`
5. `late_fee_link_sent` (conditional)
6. `registered`
7. `returned` (exception)

Rules:
- `late_flag = true` if now > `ard_deadline` and not submitted
- gate progression to `registered` when late fee pending

## 7.2 Full Annual Return (`full_annual_return_filing_aos`)

Seed stages:

1. `service_ordered`
2. `accounts_pending`
3. `accounts_sent_for_approval` (skip for client-ready accounts)
4. `accounts_received_approved`
5. `sig_docs_sent`
6. `sig_docs_received`
7. `late_payment_link_sent` (conditional)
8. `submitted`
9. `registered`
10. `returned`

Branching from `financial_statements_option`:
- accounts ready
- buy dormant
- buy dormant audited
- refer accountant

---

## 8) ARD/CRO and deadline logic

For both services:

- Pull ARD from CRO (existing integration extension)
- Compute `ard_deadline = ard + interval '56 days'`
- Save both snapshot + portfolio
- Recompute due buckets (`due_this_week`, `due_this_month`, `overdue`) in query layer or materialized fields

---

## 9) Task automation and reminders

Use existing task automation framework with `_aos` stage keys.

Automations:

- Monday list tasks:
  - Anca: first annual returns due this week
  - Tara: full annual returns due this week

- ARD trigger:
  - create `Prepare & Send B1 for Signature`

- Full annual early warning:
  - `accounts_pending` and deadline <= 14 days -> create `Accounts chase required`
  - escalation at <= 7 days

- Weekly reminders:
  - signature chase
  - late fee payment chase
  - returned/resubmission chase

---

## 10) API and UI additions

## 10.1 New API surface (recommended)

- `GET /one-off-portfolios/list?portfolio_type=...&status=...&due=...`
- `GET /one-off-portfolios/:id`
- `PATCH /one-off-portfolios/:id` (invoice, notes, paid, pps/ipn, accounts/vif fields)
- `POST /one-off-portfolios/:id/actions/sync-ard`
- `POST /one-off-portfolios/:id/actions/mark-late-fee-paid`

## 10.2 Portfolio columns to expose (matching your sheet)

- PAID, TYPE, STATUS, COMPANY NAME, NUMBER, ARD, ARD DEADLINE, INVOICE,
  PPS-IPN, ACCOUNTS, VIF/PPS, NOTES

---

## 11) Backward compatibility and migration safety

1. Existing services untouched unless `service_type` ends with `_aos`.
2. Existing first annual legacy key (`first_annual_return`) can coexist via mapping bridge:
   - internal compatibility mapping from old key -> new `_aos` key where needed.
3. Add feature flag for controlled rollout:
   - `ENABLE_ADDITIONAL_ONE_OFF_AOS=true|false` (default false initially in staging)
4. No destructive schema changes to existing recurring/ongoing tables.

---

## 12) Implementation phases

## Phase A — Schema + registry

- migration: create `additional_one_off_service_snapshots`
- migration: create `one_off_service_portfolios`
- add `_aos` registry module

## Phase B — Ingestion

- extend extraction to recognize provided payload structures
- materialize `_aos` order service lines
- snapshot + portfolio upsert hooks

## Phase C — Workflow templates

- seed service templates + stages + transitions for 2 services
- add stage gating rules (late fee, accounts readiness)

## Phase D — Automation

- ARD fetch + deadline calc + resync endpoint
- task automation + reminders (Monday/ARD/14-day/7-day)

## Phase E — API + dashboard

- list/detail/update APIs for portfolio table
- due filters, owner views, late indicators

## Phase F — hardening

- idempotency checks on upserts and stage actions
- regression test for existing ongoing/formation flows
- data migration script for legacy `first_annual_return` rows if needed

---

## 13) Testing plan

### Unit
- `_aos` key recognition and registry resolution
- payload normalization for both sample request structures
- accounts pathway parsing for full annual

### Integration
- order-form submit with `first_annual_return_filing_aos`
- order-form submit with `full_annual_return_filing_aos`
- verify: order_service + snapshot + portfolio + stages created
- stage transitions with late gate and accounts gate

### Regression
- ongoing standalone services unchanged
- formation + existing additional services unchanged
- task automation existing rules unaffected

---

## 14) Open decisions (to confirm before coding)

1. Exact CRM owner resolution (name-to-user-id) for Anca/Tara in each environment.
2. Whether ARD is mandatory at creation or can be null until CRO sync succeeds.
3. If full annual `accounts_status` should be enum or free text plus enum key.
4. Whether to expose one combined portfolio endpoint or separate by `portfolio_type`.
5. Whether legacy `first_annual_return` should auto-migrate to `_aos`.

---

## 15) Immediate next coding ticket breakdown

1. **Ticket 1:** Create migrations for snapshot + portfolio tables.
2. **Ticket 2:** Add `_aos` registry + extraction extension + service line mapping.
3. **Ticket 3:** Implement snapshot/portfolio repositories + upsert integration in order-form submit.
4. **Ticket 4:** Seed stage templates and transitions for the two services.
5. **Ticket 5:** ARD/deadline sync job + API action.
6. **Ticket 6:** Task/reminder automation rules for Anca/Tara operations.
7. **Ticket 7:** Portfolio list/detail/update APIs + filters and late indicators.
8. **Ticket 8:** Regression and rollout controls.

