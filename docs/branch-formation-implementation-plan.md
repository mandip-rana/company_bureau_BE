# Branch Formation — Implementation Plan (CRM)

This plan ties together the **“Complete Formation Document”** (and your end-to-end process diagram) with the **current Company Bureau CRM backend** so we can add **Branch Formation** without destabilising **Company Formation** or the shared lead → order → AML pipeline. It incorporates **follow-up architectural reviews** so the design stays **dynamic** for **UK Formation**, **Readymade / Shelf**, and **Express Formation**, and includes **edge refinements** for scale (registry, context builder, guards, versioning, readiness, idempotency, errors).

**Product rule:** **Company Formation** and **Branch Formation** share the **same CRM process up to and including successful order form submit** (see **Process boundary** below). **After** submit, behaviour splits by **`formation_type` → `service_key`**, templates, data tables, and strategies.

---

## Process boundary — same until order form submit, different after

This is a **non-negotiable** scope line for implementation: **one front-office path**, **no duplicate lead/order-form pipelines** per formation type **before** submit.

### Through order form submit (Company **and** Branch — **identical process**)

For **both** products, the CRM should use the **same** stages of work:

| Phase | Shared behaviour |
|-------|------------------|
| Lead | Creation, assignment, outcomes (proceed / lost / duplicate), same APIs and patterns |
| Order form issued | **`order_form_requests`** with token, email, **`formation_type`** set to the intended product (`company`, `branch`, …) |
| Client fills form | Website form posts to the **same** **`POST .../order-form-requests/submit`** |
| Submit handling | **One** service pipeline: normalise **`meta_json`**, create **submission** row, upsert **client**, create **order**, create **`order_services`** + runtime **stages** inside **one transaction** (details in §4.5) |

**What differs *only inside* that shared submit transaction** (not a second process):

- **`formation_type`** on the request/submission (**which product was ordered**).
- **Payload shape** in **`meta_json`** (different Gravity Forms fields — Company vs Branch).
- **Extractor + which `formation_*_data` row** is written and **when** (Company vs Branch table — still part of the **same** `executeOrderFormSubmissionInTransaction`).

**Do not** build a parallel “Branch-only” lead journey, duplicate submit endpoint, or separate order-creation flow **through submit** — that would fork operations and break the single funnel.

### After order form submit (diverges by requirement)

**Here** the plans intentionally differ — driven by product rules, not by duplicating the ingest pipeline:

| Concern | How it diverges |
|---------|-----------------|
| **Workflow** | **`order_services.service_key`** → **`company_formation`** vs **`branch_formation`** template (**different** `order_service_stages`) |
| **Structured data** | **`formation_company_data`** vs **`formation_branch_data`** (and future tables) |
| **AML / compliance** | **Strategy** per **`service_key`** (bond/VIF vs parent docs, etc.) |
| **Documents & stages** | Branch-specific stages (parent docs, F12/F13, lodge, …) vs company formation stages |
| **Assignment / reminders** | Stage graph + **`service_document_requirements`** per product |

**Summary:** **Same funnel to the moment the order exists and the first workflow line is created.** **Different automation, stages, and compliance** from that point forward.

---

## Executive summary

**Verdict:** The direction (**`service_key` per formation**, **workflow templates**, **strategies**, **`formation_branch_data`**, **stage-driven assignment**, **config-driven docs**, **order-level payment**, **backend pack guards**) is **production-grade**.

**Additional refinements (before / during coding):**

| Topic | Decision |
|-------|----------|
| **Scope** | **Same CRM path through order form submit** for Company and Branch; **after** submit, **`service_key`** + templates + strategies diverge (**Process boundary** section). |
| **`service_key`** | **Locked registry** (below) — backend-owned; stored on **`order_services.service_key`**; breaking changes forbidden without migration + version bump. |
| **Context** | **`getFormationContext(order, orderService)`** — single object passed into strategies, guards, readiness — no re-derivation everywhere. |
| **Transitions** | **Central guard** (e.g. `canMoveToStage` / transition service) — not scattered across controllers and cron. |
| **Doc requirements** | Table **`version`** + **`is_active`**; **snapshot** requirement version on **`order_services`** (or order line metadata) so **old orders keep old rules**. |
| **Readiness** | **`getFormationReadiness(context)`** — `canAssign`, blocking reasons — shared by UI, guards, automation. |
| **One-off vs ongoing** | Use **`order_services.service_type`** (`one_off` \| `recurring`) — column already exists in `074_orders_workflow_engine.sql`; add **`sub_type`** only if product needs finer grain later. |
| **`formation_branch_data` FK** | **`order_id` → `orders.id` only** (final). |
| **Order form** | **One** public ingress (`POST .../order-form-requests/submit`); **separate** extractors + **per-formation tables**; raw JSON always on **`order_form_submissions`**. |
| **Portal (no token)** | **`formation_type` REQUIRED** (no silent default to Company); token path uses stored type (**§4.5.8**). |
| **Canonical workflow key** | **`order_services.service_key`** is **source of truth** for runtime; **`formation_type`** = input/audit only — map once at line creation (**§4.5.9**). |
| **Automation** | **Idempotent** assignment + optional automation logs. |
| **Errors** | Document HTTP semantics for blocked transitions and strategy failures (below). |

---

## 1. Service Key Registry (FINAL — lock before implementation)

**This is mandatory.** Drift breaks APIs, seeds, reports, and frontend routing.

### 1.1 Canonical values (snake_case, stable)

| `service_key` | Product |
|---------------|---------|
| `company_formation` | Irish standard company formation (existing) |
| `branch_formation` | Irish branch registration |
| `uk_formation` | UK formation (future) |
| `shelf_company` | Readymade / shelf sale & transfer (future) |
| `express_formation` | Express Irish path (future) |

**Rules:**

- **Only these strings** (unless a new row is added via **migration + API doc update**).
- **No synonyms** in DB (e.g. not both `readymade_formation` and `shelf_company`).
- **Backend owns the list:** expose via a small **constants module** and/or **GET /meta/service-keys** if the SPA needs discovery — **never** hardcode formation-specific branches in the client without syncing to this registry.

### 1.2 Where it lives

| Location | Field |
|----------|--------|
| Primary store | **`order_services.service_key`** — each order line is one formation product instance. |
| Template lookup | **`service_stage_templates.service_key`** — one active template per key. |
| Document requirement seeds | **`service_document_requirements.service_key`** (or equivalent). |

### 1.3 API contract

- **Create order / order line:** accept optional `service_key`; default remains **`company_formation`** only where backward compatible — **Branch intents must send `branch_formation`** explicitly once Branch goes live.
- **Read paths:** every **GET order / order service** response includes **`service_key`** on each line so the UI selects the correct pipeline **without inferring** from `company_type` alone.

### 1.4 Ownership

- **Backend is source of truth** for allowed keys and validation (reject unknown keys with **400**).
- Frontend may map keys to labels/routes locally but **must not** invent new key strings.

---

## 2. Objectives

- Preserve **one shared front-office process through order form submit** for **Company** and **Branch** (and future formations); branch-specific behaviour **starts after** submit.
- Ship **Branch Formation** with correct **post-submit** **stages, documents, reminders, and assignment rules** (per business spec).
- Reuse **`service_stage_templates` → `order_services` → `order_service_stages`** and shared features (stage email, documents, reminders, AML HQ integration) **after** submit, with **`branch_formation`** template where Branch differs.
- Keep **`company_formation`** behaviour unchanged for existing rows.
- Establish a **repeatable pattern**: new formation = **same ingest → then** registry key + template + strategy + type-specific table + versioned document seeds.

---

## 3. Business requirements (Branch vs Company) — summary

**Source:** Formation document Part 3 + router diagram (FT2 Branch path).

**Scope:** Differences below apply **after order form submit** (operational / compliance / stages). **Lead → order form → submit** remains the **shared** process (**Process boundary** section).

- Branch = **foreign parent**; parent-company evidence + **F12/F13**; no standard company pack for **one-off**.
- **Assignment:** PA + reliance vs others — **stage-visible** (see §5).
- **Payment:** order header authority (see §4.5).

*(Ops workshop for exact emails and reminder cadence.)*

---

## 4. Current CRM backend (facts)

- **Workflow:** `service_stage_templates`, `service_stage_template_steps`, `order_services`, `order_service_stages`, **`workflow_stage_transitions`** (allowed edges).
- **Seeded reference:** `company_formation` in `074_orders_workflow_engine.sql`.
- **`order_services.service_type`:** already **`one_off` / `recurring`** — use for **one-off branch vs future ongoing branch services** (see §8).
- **Order form:** template resolution by **`svc.serviceKey`** with fallback to `company_formation` — Branch must bypass wrong fallback when intent is explicit.
- **`formation_company_data`:** company-centric — **not** the long-term home for Branch parent fields.
- **Orders:** **`payment_status`**, **`invoice_status`**, **`is_digital_pack`**, **`company_type`**, **`order_type`** on order header.
- **Submit pipeline today:** `order-form-request.controller.js` → **`submitOrderForm`** → `orderFormRequestService.submitOrderForm` → **`executeOrderFormSubmissionInTransaction`**. When **`order_form_requests.formation_type === 'company'`**, the service calls **`extractCompanyData`** and **`formation_company_data`** insert **before** the order row is created (historical shape: **`lead_id` + `order_form_request_id`**).

---

## 4.5 Order form: one HTTP flow, separate formation data models

Each formation product can use a **different Gravity Form / website form** and therefore a **different JSON shape**. **Through submit**, Company and Branch still use the **same operational pipeline** (token → submit → client → order → lines); see **Process boundary** at the top of this document.

### 4.5.1 Principle: one ingress, polymorphic persistence

| Layer | **Same through submit** (Company & Branch) | **May differ after submit** (by formation) |
|-------|-------------------|---------------------------|
| **HTTP** | **`POST /api/v1/.../order-form-requests/submit`** — single webhook URL | N/A |
| **Request identity** | Token / unlinked flow; **`order_form_requests`** carries **`formation_type`** | Which **`formation_type`** value (`company`, `branch`, …) |
| **Raw payload** | **`order_form_submissions.meta_json`** — full audit trail | **JSON schema** per form |
| **Normalisation** | Shared **`normalizeOrderFormMetaJson`** (+ extensions) | Per-formation field mapping inside normalisers / extractors |
| **Inside submit txn** | Client, **`orders`**, **`order_services`**, first **stages** created the **same way** | **`service_key`** on lines; **`formation_*_data`** target table; extract/persist timing |
| **Workflow execution** | First stage instances created from template | **Different** templates (`company_formation` vs `branch_formation`) → **different** stage graphs from the **first** post-submit step onward |
| **Structured CRM fields** | — | One **table per formation shape**: **`formation_company_data`**, **`formation_branch_data`**, … |

**Do not** put Branch-, UK-, Shelf-specific columns on **`formation_company_data`**. That table stays **Company Formation’s** model.

### 4.5.2 Mapping: `formation_type` ↔ `service_key` ↔ extractors

- **`order_form_requests.formation_type`** (and **`order_form_submissions.formation_type`**) — **input / audit** — which form was sent (“this token is for Branch”). **Not** the runtime source of truth after lines exist — see **§4.5.9**.
- **`service_key`** on **`order_services`** — **canonical** for template, strategy, documents — **§4.5.9**.

**Recommended alignment:**

| `formation_type` (request / submission) | Default `service_key` on created lines |
|----------------------------------------|----------------------------------------|
| `company` | `company_formation` |
| `branch` | `branch_formation` |
| `uk` (future) | `uk_formation` |
| `shelf` / `readymade` (future) | `shelf_company` |
| `express` (future) | `express_formation` |

Implement a small **`resolveServiceKeyFromFormationType(formationType)`** in backend — **single place** — used when building **`submissionServices`** / template resolution so the controller stays dumb.

### 4.5.3 Where persistence runs (inside `executeOrderFormSubmissionInTransaction`)

Today (simplified):

1. Normalise **`metaJson`**, create **`order_form_submissions`** row (always).
2. **`if (formationType === 'company')`** → **`extractCompanyData`**, **`formation_company_data.create`**.
3. Client upsert, **`orders.create`**, **`createOrderFormSubmissionServiceLines`** (templates + **`order_services`**).

**Target pattern for all formations:**

1. **Always** persist **`meta_json`** on the submission (unchanged).
2. **`switch (request.formationType)`** (or strategy/registry):
   - **`company`:** keep current **`extractCompanyData`** + **`formation_company_data`** insert (**backward compatible**).
   - **`branch`:** **`extractBranchData(metaJson)`** → **`formation_branch_data.create`** with **`order_id`** — insert **after** **`orders.create`** / **`updatedOrder.id`** exists (matches §5.8 FK decision). Optionally store **`lead_id`** / **`order_form_request_id`** as **non-FK denormalised** columns only if reporting needs them **without** joining orders.
   - **Future types:** **`extractUkData`**, **`extractShelfData`**, etc., each writing **only** its table.

**Important:** Branch (and other **`order_id`-scoped tables**) must **not** run the formation-table insert **before** the order row exists unless you add nullable **`order_id`** and patch later — **prefer one insert after order create** in the same transaction.

### 4.5.4 Validation and “dynamic” submit

- Extend **`order-form-request.validation.js`** so **`formation_type`** allows **`branch`** (and future keys) — not only **`company`**.
- **Unlinked:** **`formation_type` required** — **§4.5.8** (no silent **`company`** default).
- **`validateSubmitPayload` (token path):** optional extra checks per formation inside **`meta_json`** (e.g. parent company name for Branch) — can start **lenient** and tighten per product.

### 4.5.5 Reads: “dynamic” formation payload for CRM / AML

- **GET lead order form / formation snapshot:** today biased to **`formation_company_data`**. Evolve to **polymorphic read**:
  - **`getFormationSnapshotForLead(leadId)`** → `{ formationType, company: … \| branch: … \| null }` based on **`formation_type`** + which table has a row.
- **AML / strategies:** use **`getFormationContext`** (§5.2) so orchestration pulls **company** OR **branch** (or future) snapshot **without** `if` chains scattered across the codebase.

### 4.5.6 Summary table (data models)

| Formation | Structured table | Raw JSON |
|-----------|------------------|----------|
| Company (Irish) | **`formation_company_data`** | **`order_form_submissions.meta_json`** |
| Branch | **`formation_branch_data`** (`order_id`) | same |
| UK (future) | **`formation_uk_data`** | same |
| Shelf (future) | **`formation_shelf_company_data`** | same |
| Express (future) | **`formation_express_data`** or embedded if minimal | same |

### 4.5.7 Lifecycle asymmetry (Company vs Branch) — schema and decisions

**What the plan encodes (see also §4 facts, §4.5.3, §5.8):**

| | **Company (`formation_company_data`)** | **Branch (`formation_branch_data`)** |
|---|----------------------------------------|----------------------------------------|
| **Link in schema** | **`lead_id` + `order_form_request_id`** (no **`order_id`** column on that table today) | **`order_id` → `orders.id`** (required) |
| **Typical insert order in submit** | **Before** **`orders.create`** — **current / historical** behaviour (**§4**, **§4.5.3**) | **After** **`orders.create`** — same transaction, once **`order_id`** exists |

**Schema asymmetry:** Company snapshots are **naturally “pre-order” at the row level** (lead/request scoped); Branch rows **cannot** exist without an order. That is an **intentional** difference in the plan, not an accident.

**Transaction note:** In **`executeOrderFormSubmissionInTransaction`**, steps run in **one DB transaction**. If **`orders.create`** fails, the transaction **rolls back** the Company formation insert too — you do not get a **committed** `formation_company_data` row **without** a **committed** order from **that same failed submit**. Asymmetry matters for **model design and reporting**, not for “orphan rows on every failed order” **inside** that single transaction.

**Decisions (as stated in the plan evolution):**

- **Short term:** **Keep Company as-is** for **backward compatibility** — do not move Company’s persist timing or add **`order_id`** to **`formation_company_data`** in the **same** release as Branch go-live unless you run a full regression / migration plan.
- **Long term (optional):** **Unify the model** by having Company also **persist after `orders.create`** and/or add **`order_id`** to **`formation_company_data`**, so both products align on “one snapshot row per order” — **only** as a **separate, tested** initiative.

### 4.5.8 Token-less (portal) `POST /submit` — `formation_type` without a token

The same public endpoint is used: **`POST .../order-form-requests/submit`** (`order-form-request.routes.js`). If the body has **no** `token` (and no Bearer token), the controller uses the **unlinked** path: **202** + queue, or inline processing — see `order-form-request.controller.js` and `stageUnlinkedOrderFormSubmission`.

#### How it differs from the token path

| Path | Where `formation_type` comes from |
|------|-----------------------------------|
| **With token** | The existing **`order_form_requests`** row (**trusted** — set when CRM sent the order form) — **not** primarily from the submit JSON. Submit payload is mainly **`meta_json`** + **`form_version`**. Do **not** override this with an arbitrary default from the client unless product explicitly allows overrides. |
| **Without token (portal / unlinked)** | **`formation_type` is REQUIRED.** Missing value → **reject** (**400**) — **do not** default to **`company`**. A silent default runs the **wrong workflow** (e.g. Company Formation for a Branch submission). Persist resolved type on **`order_form_unlinked.formation_type`** before the async job. |

#### Rule: trusted token vs required portal field

| Scenario | Rule |
|----------|------|
| **`token` present** | Use **`order_form_requests.formation_type`** from the DB (**trusted**). |
| **No token** (portal) | **`formation_type` MUST** be present on the request — **top-level** or, if the portal only posts one blob, inside **`meta_json`** after normalisation — but **one** of these must yield a non-empty allowlisted value. **No default → `company`**. |

**Risk of defaulting to `company`:** omitted portal field silently creates **`company_formation`** stages and **`formation_company_data`** for a submission that was meant to be Branch/UK/etc.

**Implementation:** extend **`validateUnlinkedSubmitPayload`** to **require** `formation_type` (after resolving top-level vs `meta_json`); update **`stageUnlinkedOrderFormSubmission`** to **stop** using **`DEFAULT_FORMATION_TYPE`** / implicit **`company`** when the field is absent.

**In-repo (current):** `order-form-request.validation.js` → **`validateUnlinkedSubmitPayload`**; `order-form-request.service.js` → **`stageUnlinkedOrderFormSubmission`** (filters `formation_type` out of the blob used to build flat `metaJson`); **`order-form-unlinked.repository.js`** stores **`formation_type`**.

#### Recommended payload shape (unlinked / portal)

- **Preferred:** **top-level** `formation_type` on the `POST` body, together with **`meta_json`** and optional **`form_version`**:

```json
{
  "formation_type": "branch",
  "form_version": "v1",
  "meta_json": { }
}
```

- **Inside `meta_json` only:** when the website posts a **single** JSON blob, **`meta_json.formation_type`** can satisfy the **required** rule if top-level is omitted — resolve in **one** normaliser so validation sees exactly one canonical value (**still required**; never infer Company).

**Canonical short codes** (align with **§4.5.2** / **`resolveServiceKeyFromFormationType`):** e.g. `company`, `branch`, `uk`, `express` (and later `shelf` → **`shelf_company`**). **Validate** against an allowlist; map to **`service_key`** in **one** module — same rule as token submissions once an **`order_form_request`** / submission carries the type.

#### Implementation checklist when enabling Branch (and others) on portal

1. **Require** **`formation_type`** for unlinked submits (**validation** + **400** if missing after top-level / `meta_json` resolution); **remove** silent default to **`company`**.
2. **Extend** allowlist so **`formation_type`** is not restricted to **`company`** only once Branch/UK/Express are supported.
3. **Remove** the hard runtime check in **`stageUnlinkedOrderFormSubmission`** that rejects **`formationType !== 'company'`** (replace with allowlist + required-field behaviour above).
4. Ensure **`processUnlinkedOrderFormJob`** (and any path that materialises **`order_form_requests`** / runs **`executeOrderFormSubmissionInTransaction`**) passes **`formation_type`** through so **`submissionServices`** get the correct **`service_key`** (Branch pipeline vs Company), same as token submit.

#### Principle

**Same business pipeline after the system knows `formation_type`;** only **discovery** differs (**trusted** token row vs **explicit** portal field). **Do not** add a second portal-specific submit URL unless product explicitly requires it — keep **one** **`POST /submit`**. For portal, **unknown product = reject**, not default.

### 4.5.9 Canonical workflow truth: `service_key` vs `formation_type` (avoid two sources of truth)

**Is this required for the plan?** **Yes** — write it down **before coding** so templates, AML strategies, and document rules never follow the wrong key.

| Field | Role |
|-------|------|
| **`formation_type`** | **Input only** — captured on **`order_form_requests`**, **`order_form_submissions`**, **`order_form_unlinked`** (“what the client intended” + audit trail). Short codes: `company`, `branch`, … |
| **`service_key`** | **Canonical for workflow** once an **`order_services`** row exists — templates, **`service_document_requirements`**, **`getFormationStrategy(serviceKey)`**, stage graphs, guards. Values from **§1 registry**. |

**Drift risk:** `formation_type = branch` but a bug writes **`order_services.service_key = company_formation`** → wrong template, wrong AML strategy, wrong documents.

**Rules:**

1. **Single mapping at creation:** when instantiating **`order_services`**, set **`service_key = resolveServiceKeyFromFormationType(formation_type)`** in **one** code path — **no ad-hoc overrides** elsewhere.
2. **After submit / for all runtime behaviour:** resolve workflow from **`order_services.service_key`** (via **`getFormationContext`** / order line). **Do not** branch core logic on **`formation_type`** alone when **`service_key`** is available — **`service_key` wins**.
3. **`formation_type`** on the submission remains useful for **reporting**, **email templates**, and **proving intent**; it should **match** the inverse mapping of the line’s **`service_key`** at creation time. Add **integration tests**: each allowed **`formation_type`** → expected **`service_key`** on created lines.
4. **Changing product mid-flight** (if ever allowed) = **explicit** migration or new order line with new **`service_key`** — not silent edits to one field without the other.

**Summary:** **`formation_type`** = intake label; **`service_key`** = **source of truth for execution**. One directional flow: **input → map once → persist `service_key` → run everything from `service_key`.**

---

## 5. Refined architecture — “Formation family”

### 5.1 Core pattern

| Concern | Mechanism |
|---------|-----------|
| Product | **`service_key`** from **§1 registry** |
| Flow | Dedicated **template** per key |
| Behaviour | **Strategy** per key |
| Data | **`formation_branch_data`** for Branch (FK **`order_id`**) |
| Docs | **Versioned** `service_document_requirements` + snapshot on line creation |

### 5.2 Formation Context Builder (required)

**Problem:** strategies and guards would each re-derive client type, AML, payment, documents.

**Fix:** one builder used everywhere:

```text
getFormationContext(order, orderService, clientRow?) → FormationContext
```

**Suggested shape** (adjust to real models):

```js
// Illustrative — not a committed code contract
{
  serviceKey,           // from orderService
  orderId,
  orderServiceId,
  clientType,
  isPA,
  hasRelianceLetter,
  paymentStatus,        // from order
  invoiceStatus,
  amlStatus,            // from aml_profiles / orchestration snapshot as applicable
  companyType,          // order header if needed
  serviceType,          // order_services.service_type: one_off | recurring
  documentsSummary,     // optional pre-loaded counts by document_type_key
}
```

**Usage:**

- **`strategy.handleX(context)`** — never pass raw `req.body` + scattered loads.
- **`getFormationReadiness(context)`** — uses same context (§7).
- **`canMoveToStage(...)`** — loads or receives context once per request.

### 5.3 Strategy layer

Keep **`src/modules/formations/`** (or equivalent) with **`getFormationStrategy(serviceKey)`** returning an object with narrow methods. Strategies **read** `FormationContext`; they **do not** rebuild it from scratch.

### 5.4 Assignment: stage-based

Same stage pattern as before; automation runs **only** when transitioning into stages like **`ready_for_assignment`**, and **only after** central guard approval (§6).

### 5.5 Document checklist: configurable **and versioned**

**Table** (name may be `formation_document_requirements` — stay consistent in migrations):

| Column | Purpose |
|--------|---------|
| `service_key` | Registry key |
| `document_type_key` | Stable key |
| `requirement` | `required` \| `conditional` \| `optional` |
| `condition_json` | Optional rule |
| `sort_order` | |
| **`version` INT** | **Increment** when business rules change |
| **`is_active` BOOLEAN** | Soft-deprecate rows without deleting history |

**Snapshot (critical):** when an **`order_services`** row is created, persist **`document_requirements_version`** (or **`requirements_rule_set_id`**) on that line so **existing orders** evaluate completeness against the **rules that existed at creation**, while **new orders** use the latest **`is_active`** rows for that `service_key` + max version (or explicit “current version” pointer).

**Without snapshot:** rule updates would **retroactively** block or unblock old orders — unacceptable.

### 5.6 Payment: order-level authority

Unchanged: stages **read** `orders.payment_status` / `invoice_status`; they **do not** own Xero or invoicing.

### 5.7 Digital / company pack: backend enforcement

Unchanged: strategy **`isPackGenerationAllowed`** + endpoint/job guards.

### 5.8 Data: `formation_branch_data` — **FK final**

| Decision | **FINAL** |
|----------|-----------|
| Foreign key | **`order_id` → `orders.id`** **NOT** `lead_id` / `order_form_request_id` as primary link |

**Why:** stable CRM lifecycle, simple joins to **`order_services`**, aligns with assignment and documents.

**Order form submit:** insert **`formation_branch_data`** in the **same transaction** as **`submitOrderForm`**, **after** `orders.create`, per **§4.5.3**. **`formation_company_data`** stays Company-only.

**Optional:** denormalised **`lead_id` / `order_form_request_id`** on **`formation_branch_data`** for reporting; **primary** link remains **`order_id`**.

---

## 6. Stage transition guards (single enforcement point)

**Risk:** logic duplicated in controllers, services, and cron.

**Fix:** central API — e.g. **`order-service-stage-transition.service.js`** (name illustrative):

```text
canMoveToStage({ order, orderService, fromStage, toStageKey, actor })
  → { allowed: boolean, reasons: string[], httpStatus?: number }
```

**Internally (order may vary):**

1. Resolve **`FormationContext`**.
2. **`validatePayment()`** — read order flags.
3. **`validateDocuments(toStageKey)`** — use **`service_document_requirements`** at **line’s snapshotted version** + uploaded docs.
4. **`validateAML(toStageKey)`** — delegate **strategy** + existing AML state.
5. Check **`workflow_stage_transitions`** (if DB-driven) or template rules for **allowed edge**.

**Controllers** call this **once** before persisting stage change. **Cron / automation** calls the **same function** — never a second copy.

**Optional:** `assertTransitionOrThrow` mapping:

- Missing docs / business rule → **422 Unprocessable Entity** with `blockingReasons`.
- Illegal edge / wrong current stage → **409 Conflict**.

---

## 7. Derived readiness layer

**Avoid repeating:** `docsUploaded && amlDone && paymentOk` in UI, hooks, and jobs.

```text
getFormationReadiness(context) → {
  canAssign: boolean,
  canProceedToDocPrep: boolean,  // name as needed
  blockingReasons: Array<{ code: string, message: string }>,
}
```

**Used by:**

- Dashboard / order detail **API** (single field group).
- **`canMoveToStage`** (may delegate subset checks).
- **Automation** (e.g. only enqueue assignment when `canAssign`).

Implementation can **compose** strategy hooks + shared checks to avoid double logic.

---

## 8. One-off Branch vs future ongoing Branch

**Structural enforcement:**

- **`order_services.service_type = 'one_off'`** for the scoped Branch product in this document.
- **Future** ongoing branch compliance: **`service_type = 'recurring'`** (and possibly different **`service_key`** or same key + different template — product decision).

**Optional later:** `order_services.metadata` JSON or **`sub_type`** column if you need **`branch_one_off`** vs **`branch_compliance_retainer`** beyond `service_type`.

---

## 9. Branch workflow (stage graph)

Unchanged narrative:

```
parent_docs_requested
  → docs_pending
  → docs_received
  → [aml_pending if applicable]
  → ready_for_assignment → (idempotent automation: assign formation user)
  → f12_f13_preparation
  → sign_docs_sent
  → signed_docs_received
  → application_lodged
  → cro_response → returned | approved → branch_registered
```

---

## 10. Idempotency in stage automation

**Risk:** cron or double webhook fires assignment twice.

**Rules:**

- Before assign: **`if (!orderService.assigned_to_user_id)`** (or your actual column name) **then** assign.
- Prefer **DB-level uniqueness** or **“last automation run”** metadata if you need stronger guarantees.
- **Optional:** **`stage_automation_logs`** (order_service_id, stage_key, action, outcome, at) for audit.

---

## 11. Error handling strategy (API / domain)

| Situation | Preferred behaviour |
|-----------|----------------------|
| Missing documents / readiness fails | **422** with **`blockingReasons`** array (machine-readable `code` + human `message`). |
| Transition not allowed (wrong stage / illegal edge) | **409 Conflict** with clear message. |
| Unknown **`service_key`** | **400 Bad Request**. |
| Strategy throws / unexpected failure | **Log** + **safe fallback** for non-critical paths (e.g. default **company** strategy for AML **only** where explicitly allowed); **fail closed** for pack generation and money-critical paths — **no silent allow**. |

Document this in the **internal API guide** for formation endpoints.

---

## 12. Review matrix — prior suggestions

| Item | Status |
|------|--------|
| Same process **through order form submit**; diverge **after** | **Locked** — **Process boundary** section + §2 Objectives + §4.5.1 |
| Unlinked portal **`formation_type`** | **§4.5.8** — **required** if no token; token path uses **stored** type; allowlist + **`resolveServiceKeyFromFormationType`** |
| **`service_key` vs `formation_type` drift** | **§4.5.9** — **`service_key`** canonical at runtime; map once at **`order_services` create; test matrix |
| `service_key` architecture | **Locked** — §1 |
| Separate Branch template | **Yes** |
| Strategy pattern | **Yes** — §5.3 + context §5.2 |
| `formation_branch_data` | **Yes** — **`order_id` FK** §5.8 |
| Stage assignment | **Yes** — §9 + idempotency §10 |
| Config docs | **Yes** — §5.5 versioning |
| Payment separation | **Yes** |
| Backend pack enforcement | **Yes** |
| Context builder | **Added** — §5.2 |
| Central guards | **Added** — §6 |
| Readiness | **Added** — §7 |
| One-off structural | **Added** — §8 |

---

## 13. Application areas

### 13.1 Order form & resolution

- **Do not add new submit routes** — keep **`POST .../order-form-requests/submit`**; implement polymorphism inside **`executeOrderFormSubmissionInTransaction`** (**§4.5**).
- **Portal / token-less:** same endpoint — **`formation_type` REQUIRED** (top-level or resolved from **`meta_json`**); **no default to `company`**; **`validateUnlinkedSubmitPayload`** + **`stageUnlinkedOrderFormSubmission`** / **`processUnlinkedOrderFormJob`** — **§4.5.8**.
- Extend **`formation_type`** + validation for **`branch`**; add **`extractBranchData`**, **`resolveServiceKeyFromFormationType('branch')` → `branch_formation`** on **`order_services`**.
- Insert **`formation_branch_data`** after **`orders.create`** (**`order_id`**), same transaction as today’s Company path.

### 13.2 AML

- Strategies consume **`FormationContext`** only.

### 13.3 Automation

- Entry **`ready_for_assignment`**: call **`canMoveToStage`**, then **`getFormationReadiness`**, then idempotent assign.

### 13.4 F12/F13

- Behind **`branch_formation`** + guards.

---

## 14. Implementation phases

| Phase | Scope |
|-------|--------|
| **0** | **Publish §1 registry** in code + ticket; ops sign-off **stage_key** list; document **snapshot field** name for requirement version. |
| **1** | Migrations: **`branch_formation`** template; **`formation_branch_data`(`order_id`)**; **`service_document_requirements`** with **`version`/`is_active`**; snapshot column on **`order_services`**; context builder + guard skeleton; strategy stubs; **`executeOrderFormSubmissionInTransaction`**: **`formation_type === 'branch'`** → **`extractBranchData`** + branch table insert; validation allows **`branch`**; **`resolveServiceKeyFromFormationType`**; polymorphic **formation snapshot** read API. |
| **2** | Wire AML + readiness + **`canMoveToStage`**; automation + idempotency; pack guards; **422/409** behaviour. |
| **3** | F12/F13 automation; reporting. |
| **4** | UK / Shelf / Express using same registry pattern. |

Feature flag **`ENABLE_BRANCH_FORMATION`** optional.

---

## 15. API & contracts

- **`service_key`** on every order line in responses (§1.3).
- Expose **`formationReadiness`** and/or **`blockingReasons`** on detail endpoints if useful for SPA — **same object** as guards use internally.

---

## 16. Risks & mitigations

| Risk | Mitigation |
|------|------------|
| Registry drift | Single module + validation on write + integration tests for seeds. |
| Rule change breaks old orders | **Requirement version snapshot** on `order_services` (§5.5). |
| Double assignment | §10 idempotency. |
| Guard duplication | §6 single transition service. |

---

## 17. Success criteria

- **Through submit:** Company and Branch share the **same** CRM path (lead → order form → **`POST /submit`**) — no duplicate pre-submit pipeline for Branch.
- No regression for **`company_formation`**.
- **After submit**, Branch uses **`branch_formation`** + **`formation_branch_data(order_id)`** + versioned doc rules + shared context/guards/readiness.
- New formation reuses the **same ingest**; divergence = **registry entry + template + strategy + seeds + optional table**.

---

## 18. References (in-repo)

- **Token vs unlinked submit:** `src/modules/order-form-requests/order-form-request.controller.js` — token → **`submitOrderForm`**; no token → **`stageUnlinkedOrderFormSubmission`** + queue (**§4.5.8**)
- `src/modules/order-form-requests/order-form-request.routes.js` — **`POST .../submit`** → **`submitOrderForm`**
- `src/modules/order-form-requests/order-form-request.controller.js` — token vs unlinked submit
- `src/modules/order-form-requests/order-form-request.service.js` — **`submitOrderForm`**, **`executeOrderFormSubmissionInTransaction`** ( **`formationType === 'company'`** → **`formation_company_data`** )
- `src/modules/order-form-requests/order-form-meta.normalize.js` — shared meta normalisation; extend per formation as needed
- `src/database/migrations/074_orders_workflow_engine.sql`
- `src/database/repositories/formation-company-data.repository.js`
- `src/database/repositories/order.repository.js`
- `src/modules/order-form-requests/order-form-request.validation.js`
- `src/modules/aml/aml-orchestration.service.js`

---

*This document is the architectural contract; implementation tickets should reference section numbers. SQL migrations and strategy interfaces can be generated as a follow-up once Phase 0 locks the registry and snapshot column names.*
