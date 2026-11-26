# PA Client Portal — Architecture & Implementation Plan

This document defines how the **PA Client Portal** fits on top of the existing Lead → Order → Service → Stage engine documented in [`LEAD_TO_ORDER_SYSTEM_FLOW.md`](./LEAD_TO_ORDER_SYSTEM_FLOW.md).

**API reference (payloads & responses):** [`PA_CLIENT_PORTAL_API.md`](./PA_CLIENT_PORTAL_API.md)

**Design principle:** Do not fork the business pipeline. Add a **PA actor layer** (`pa_client_id`) so the same order-form, order, service, and stage code runs for both CRM staff and PA portal users.

---

## 1. Problem statement

| Today (Standard) | Future (PA Client) |
|------------------|-------------------|
| Lead submits order form → **Client** + **Order** in CRM | PA firm onboarded first; manages many **end clients** in portal |
| One CRM client per incorporated company | **One CRM client** = PA firm only |
| Staff drive all workflow | PA sees **read-only** stages; staff keep full CRM control |
| Onboarding = email + AML | Onboarding form + reliance letter + **portal login** |

---

## 2. Recommended architecture

```
                    ┌─────────────────────────────────────┐
                    │           CRM (unchanged)            │
                    │  Leads → Staff → Orders → Stages     │
                    └─────────────────┬───────────────────┘
                                      │ pa_client_id (nullable)
                    ┌─────────────────▼───────────────────┐
                    │         PA Client Portal             │
                    │  Login → Dashboard → Managed clients │
                    │  Documents → Orders (read-only)        │
                    └─────────────────────────────────────┘
```

### What we reuse (90%+)

- `order_form_requests` + token submit (`POST /order-form-requests/submit`)
- `executeOrderFormSubmissionInTransaction()` — order + services + stages
- `executeOrderFormRevisionInTransaction()` — first-revision AML
- `order_service_stages` workflow (CRM edits; PA reads)
- AML orchestration, document generation, integrations

### What we add

- **`pa_clients`** — portal login account (PA firm)
- **`pa_client_documents`** — onboarding form + reliance letter lifecycle
- **`pa_managed_clients`** — end companies visible only in PA portal
- **Nullable `pa_client_id`** on existing tables (orders, submissions, requests)
- **Separate JWT auth** for PA portal (`type: pa_portal`)
- **CRM actions:** Send onboarding form, Send reliance letter, **Send client login**, Approve/reject uploaded reliance letter

---

## 3. Data model

### 3.1 `pa_clients` (portal account)

| Column | Purpose |
|--------|---------|
| `id` | UUID PK |
| `pa_code` | e.g. `PA000001` |
| `lead_id` | Originating CRM lead |
| `client_id` | Linked CRM `clients` row (PA firm only) |
| `firm_name`, `contact_name`, `email` | From lead |
| `password_hash` | bcrypt |
| `must_change_password` | First login |
| `login_sent_at`, `last_login_at` | Audit |

### 3.2 `pa_client_documents` (generic document requests)

| `document_type` | Flow |
|-----------------|------|
| `onboarding_form` | Token link → submit → `submitted` → staff may approve |
| `reliance_letter` | Staff sends PDF → PA uploads signed copy → `under_review` → approve/reject |

| `status` | Meaning |
|----------|---------|
| `pending` | Not yet submitted/uploaded |
| `submitted` | Onboarding form received |
| `under_review` | Reliance letter uploaded, awaiting staff |
| `approved` | Staff approved |
| `rejected` | Staff rejected (PA may re-upload) |

Future types (`vif`, `passport`, etc.) need no schema change.

### 3.3 `pa_managed_clients` (portal-only end clients)

Stores company/contact details for orders created **from PA portal**. Not duplicated as full CRM client rows.

| Column | Purpose |
|--------|---------|
| `pa_client_id` | Owner PA firm |
| `display_name`, `company_name`, `email`, `phone` | From order form |
| `order_form_submission_id` | First submission that created this managed client |

### 3.4 Extended existing tables (nullable — no impact on current rows)

| Table | New columns |
|-------|-------------|
| `leads` | `pa_client_id` |
| `clients` | `pa_client_id` |
| `order_form_requests` | `pa_client_id`, `request_type`, `source` |
| `order_form_submissions` | `pa_client_id`, `managed_client_id` |
| `orders` | `pa_client_id`, `managed_client_id` |

**`request_type`:** `order_form` | `onboarding_form`  
**`source`:** `crm` | `pa_portal`

---

## 4. CRM lead stages (PA onboarding)

| Stage / action | API (CRM) | Effect |
|----------------|-----------|--------|
| PA onboarding docs sent | `POST /leads/:id/send-reliance-letter` | Tokenised application form link + optional reliance letter; `order_form_requests.request_type = onboarding_form` |
| Reliance letter sent | `POST /leads/:id/send-reliance-letter` | *(existing)* Email + `pa_client_documents` reliance row → `pending` |
| Client login sent | `POST /leads/:id/send-client-login` | Create `pa_clients`, welcome email, link pre-submit onboarding by email |

Enquiry statuses: `Onboarding Sent` → `Onboarding Received` (on form submit) → `Client Login Sent` (on login send).

---

## 5. Onboarding form — token & pre-login submit

**Same mechanism as order form:**

1. Staff sends onboarding Gravity link with token (`order_form_requests`, `request_type = onboarding_form`).
2. Token expires **on submit only** (same as order forms).
3. If submitted **before** `pa_clients` exists:
   - Store submission with `pa_client_id = NULL`, match by normalised email.
4. On **Send client login**:
   - `UPDATE order_form_submissions SET pa_client_id = :newId WHERE email matches`
   - `pa_client_documents.onboarding_form` → `submitted` if linked submission exists, else `pending`.

On submit **after** login: save to `pa_client` profile + update document status.

---

## 6. Reliance letter workflow

```mermaid
stateDiagram-v2
  [*] --> pending: Staff sends PDF email
  pending --> under_review: PA uploads signed letter
  under_review --> approved: CRM staff approves
  under_review --> rejected: CRM staff rejects
  rejected --> under_review: PA re-uploads
  approved --> [*]: is_reliance_letter on CRM client
```

- **CRM:** `GET /clients/:id/pa-documents`, `POST /clients/:id/reliance-letter/review`
- **PA portal:** `POST /pa-portal/reliance-letter/upload` (signed Letter of Reliance only)
- On **approve:** set `clients.is_reliance_letter = true`, `pa_client_documents.status = approved`

---

## 7. PA order creation (managed clients)

PA clicks **+ New Order** → same token flow as CRM:

1. `order_form_requests` with `source = pa_portal`, `pa_client_id = X`
2. `POST /order-form-requests/submit` — **unchanged handler**
3. Pipeline hook (Phase 3): after order create:
   - `orders.pa_client_id = X`
   - Insert `pa_managed_clients` from form meta
   - `orders.managed_client_id = new managed client`
   - CRM `clients` row = **PA firm only** (not a new client per company)
   - Order + services visible in **both** CRM and PA dashboard

**PA restrictions:** read-only on `order_services` and `order_service_stages`. CRM staff retain full edit access.

---

## 8. Portal screens → data sources

| Screen | Data |
|--------|------|
| **Overview** | Counts: managed clients, orders, active orders, pending documents |
| **My Clients** | `pa_managed_clients` |
| **My Orders** | `orders WHERE pa_client_id = ?` |
| **Recurring Services** | `recurring_services` joined to PA orders |
| **Documents** | `pa_client_documents` grouped by category |
| **Profile** | `pa_clients` + document statuses |

---

## 9. Authentication

| Actor | Auth | Middleware |
|-------|------|------------|
| CRM staff | Existing JWT (`userId`, roles) | `auth.middleware.js` |
| PA client | JWT `type: pa_portal`, `paClientId` | `pa-portal-auth.middleware.js` |

Routes:

- `POST /api/v1/pa-portal/auth/login` — public
- `GET /api/v1/pa-portal/overview` — PA auth
- `/api/v1/pa-portal/*` — PA-scoped reads/uploads

CRM routes unchanged; new lead/client endpoints use existing staff auth + RBAC.

---

## 10. Phased delivery

### Phase 1 — Foundation *(implemented in migration 191 + pa-portal module)*

- [x] DB tables + nullable FK columns
- [x] PA login + JWT
- [x] `POST /leads/:id/send-client-login`
- [x] PA overview + documents list + profile
- [x] CRM document review API
- [x] Reliance letter upload from PA portal

### Phase 2 — Onboarding integration

- [x] `send-reliance-letter` with tokenised onboarding form + optional reliance
- [x] Submit handler branches for `request_type = onboarding_form`
- [x] Pre-login email linking on login send
- [x] CRM client profile shows onboarding/reliance status

### Phase 3 — PA order creation

- [x] PA portal “New order” token generation (`POST /pa-portal/order-form-requests`)
- [x] Submission hooks: `pa_client_id`, `pa_managed_clients`, `ownership_type`
- [x] CRM order detail exposes `managedClient` + `paFirm`
- [x] Read-only stage API for PA

### Phase 4 — Communications & polish

- [x] Portal notifications
- [x] Recurring services view
- [x] Password change flow
- [x] Managed client detail API

---

## 11. Safety rules (non-breaking)

1. **All new columns nullable** — existing leads/orders/clients unaffected.
2. **Default `request_type = order_form`** — existing order-form sends unchanged.
3. **Default `source = crm`** — existing submit path unchanged until PA portal sets `pa_portal`.
4. **No duplicate orders** — single `orders` row, filtered by `pa_client_id` in portal.
5. **AML defer + first revision** — same for PA-originated orders when formation AML applies.

---

## 12. Key files

| Area | Path |
|------|------|
| Migration | `src/database/migrations/191_pa_client_portal.sql` |
| PA repositories | `src/database/repositories/pa-client*.repository.js` |
| PA portal APIs | `src/modules/pa-portal/` |
| CRM PA admin | `src/modules/pa-clients/pa-client-admin.service.js` |
| Lead → login | `POST /leads/:id/send-client-login` |
| Existing pipeline | `order-form-request.service.js` (extend in Phase 2–3) |

---

*This architecture keeps the existing CRM as the system of record for workflow while giving PA firms a dedicated portal layer with minimal duplication and maximum reuse.*
