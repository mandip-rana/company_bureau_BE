# PA Client Portal — Complete API Reference

This document lists **every API** in the PA Client Portal flow (Phase 1 → Phase 4), including payloads, responses, auth, and business rules as implemented today.

**Base URL:** `/api/v1`

**Related docs:**
- [`PA_CLIENT_PORTAL_ARCHITECTURE.md`](./PA_CLIENT_PORTAL_ARCHITECTURE.md) — architecture & data model
- [`LEAD_TO_ORDER_SYSTEM_FLOW.md`](./LEAD_TO_ORDER_SYSTEM_FLOW.md) — core CRM pipeline

**Migrations:** `191` (foundation) · `192` (phases 2–4) · `193` (hardening: email dedupe, CHECK constraints, drop reverse FKs)

---

## Table of contents

1. [Conventions](#1-conventions)
2. [Data model & business rules](#2-data-model--business-rules)
3. [End-to-end flow](#3-end-to-end-flow)
4. [Phase 1 — Foundation](#4-phase-1--foundation)
5. [Phase 2 — Onboarding](#5-phase-2--onboarding)
6. [Phase 3 — PA orders & managed clients](#6-phase-3--pa-orders--managed-clients)
7. [Phase 4 — Stages, recurring, notifications, password](#7-phase-4--stages-recurring-notifications-password)
8. [Public — Order form submit](#8-public--order-form-submit)
9. [Supporting CRM APIs](#9-supporting-crm-apis)
10. [Complete API index](#10-complete-api-index)
11. [Example scenarios](#11-example-scenarios)

---

## 1. Conventions

### 1.1 Response envelope

Most endpoints return:

```json
{
  "status": 200,
  "message": "Human-readable message",
  "data": { }
}
```

Errors use the same envelope with `data: null` and an appropriate `status` (400, 401, 404, 409, 500).

PA portal auth middleware errors (missing/invalid JWT) return:

```json
{ "error": "No token provided" }
```

### 1.2 Authentication

| Type | Header | Used by |
|------|--------|---------|
| **CRM staff JWT** | `Authorization: Bearer <crm_token>` | `/leads/*`, `/clients/*`, `/orders/*`, `/uploads/*`, `/order-forms/*` |
| **PA portal JWT** | `Authorization: Bearer <pa_portal_token>` | All `/pa-portal/*` except login |
| **None** | — | `POST /pa-portal/auth/login`, `POST /order-form-requests/submit` |

PA portal JWT claims: `type: "pa_portal"`, `paClientId`, `email`.

### 1.3 Field naming

APIs accept **snake_case** and **camelCase** where noted (e.g. `managed_client_id` / `managedClientId`).

### 1.4 IDs

All entity IDs are **UUIDs** unless otherwise stated.

---

## 2. Data model & business rules

### 2.1 Hierarchy

```
PA Client (ABC Accountants)          → pa_clients (+ one CRM clients row = PA firm)
│
├── Managed Client (Company A)       → pa_managed_clients
│     email: director@companya.com
│     ├── Order 1                    → orders.managed_client_id
│     ├── Order 2
│     └── Order 3
│
└── Managed Client (Company B)
      email: admin@companyb.com
      └── Order 1
```

### 2.2 Linking rules (single source of truth)

| Relationship | Canonical direction |
|--------------|---------------------|
| PA firm ↔ CRM client | `pa_clients.client_id` → `clients.id` |
| PA firm ↔ lead | `pa_clients.lead_id` → `leads.id` |
| Order ↔ PA firm | `orders.pa_client_id` |
| Order ↔ end company | `orders.managed_client_id` |
| Order ownership | `orders.ownership_type` = `crm` \| `pa` |

**No reverse FKs** on `leads` or `clients` (removed in migration 193).  
Lookup PA account from CRM client:

```sql
SELECT * FROM pa_clients WHERE client_id = :crm_client_id;
```

### 2.3 Managed client dedupe (migration 193)

On PA portal **order form submit**, managed client resolution:

1. `managed_client_id` on the order form request → **reuse** that managed client
2. Else lookup `pa_client_id` + **normalized email** from form meta → **reuse** if found
3. Else **create** new managed client

Unique constraint: `(pa_client_id, email_normalized)` when email is present.

This mirrors CRM client dedupe (`findByEmailNormalized`) at the **managed client** layer.

### 2.4 CRM client on PA orders

On PA portal order submit, the **CRM `clients` row is always the PA firm** — never a new CRM client per end company. This is intentional and different from standard CRM order submit.

Standard CRM order submit client logic:

1. Find by `enquiry_id`
2. Find by normalized email
3. Create new client

PA portal order submit CRM client logic:

- **Always reuse** `pa_clients.client_id` (PA firm)

### 2.5 Constrained column values (migration 193)

| Column | Table | Allowed values |
|--------|-------|----------------|
| `ownership_type` | `orders` | `crm`, `pa` |
| `request_type` | `order_form_requests` | `order_form`, `onboarding_form` |
| `source` | `order_form_requests` | `crm`, `pa_portal` |

### 2.6 Document types

`pa_client_documents.document_type` enum: `onboarding_form`, `reliance_letter`.

Document `status`: `pending` | `submitted` | `under_review` | `approved` | `rejected`.

---

## 3. End-to-end flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│ CRM STAFF                                                                │
├─────────────────────────────────────────────────────────────────────────┤
│ 1. POST /leads/:id/send-reliance-letter        (onboarding email + token)│
│ 2. PUBLIC POST /order-form-requests/submit      (onboarding_form)       │
│ 3. POST /leads/:id/send-client-login           (portal account + email) │
│ 5. GET  /clients/:id/pa-documents               (review status)          │
│ 6. POST /clients/:id/reliance-letter/review     (approve/reject reliance) │
│ 7. GET  /orders/:id                             (see managedClient)      │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ PA PORTAL                                                                │
├─────────────────────────────────────────────────────────────────────────┤
│ 1. POST /pa-portal/auth/login                                           │
│ 2. POST /pa-portal/auth/forgot-password/*  (reset if password forgotten)│
│ 3. POST /pa-portal/auth/change-password    (optional, when logged in)   │
│ 3. GET  /pa-portal/me | /overview | /documents                          │
│ 4. POST /pa-portal/reliance-letter/upload       (signed reliance letter)│
│ 5. POST /pa-portal/order-form-requests          (new / additional order)│
│ 6. PUBLIC POST /order-form-requests/submit      (order_form, pa_portal) │
│ 7. GET  /pa-portal/managed-clients | /orders | stages | recurring       │
│ 8. GET  /pa-portal/notifications                                        │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Phase 1 — Foundation

### 4.1 CRM — Send reliance letter

Sends PA onboarding HTML email with a **tokenised** New Client Application Form link (`order_form_requests.request_type = onboarding_form`) and an optional Letter of Reliance link. Persists to `sent_reliance_letter`.

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/leads/:lead_id/send-reliance-letter` |
| **Auth** | CRM JWT · Permission: `LEADS` CREATE |

**Path params**

| Param | Type | Description |
|-------|------|-------------|
| `lead_id` | UUID | CRM lead |

**Request body**

```json
{
  "subject": "Action Required: Please Sign the Reliance Letter",
  "body": "<div><p>Dear Jack,</p>...</div>",
  "mailbox_id": "uuid-outlook-mailbox",
  "onboarding_form_id": "uuid-brochure-file",
  "reliance_letter_id": "uuid-brochure-file"
}
```

| Field | Required | Notes |
|-------|----------|-------|
| `onboarding_form_id` / `onboardingFormId` | Yes | From `GET /leads/onboarding-files` (New Client Application Form) |
| `mailbox_id` / `mailboxId` | Yes | Staff Outlook mailbox |
| `reliance_letter_id` / `relianceLetterId` | No | From `GET /leads/onboarding-files`; when set, `enquiries.is_reliance_letter = true` |
| `subject` | No | Defaults based on whether reliance letter is included |
| `body` | No | HTML body; defaults to built-in template. Document links (tokenised app form + optional reliance) are injected before “Kind regards” when a custom body is provided |

**Response `200`**

```json
{
  "status": 200,
  "message": "PA onboarding email sent successfully",
  "data": {
    "sent": true,
    "sentRelianceLetterId": "uuid",
    "sentRelianceLetter": { "id": "uuid", "leadId": "uuid", "onboardingFormId": "uuid", "relianceLetterId": "uuid-or-null" },
    "orderFormRequestId": "uuid",
    "tokenizedApplicationUrl": "https://www.companyformations.ie/new-client-application-order-form?token=..."
  }
}
```

**Side effects:** Creates `order_form_requests` (`onboarding_form`). Enquiry status → `Onboarding Sent`, lead type → `PA Client`. If `pa_clients` exists, document rows updated (`onboarding_form` always; `reliance_letter` only when reliance file was sent).

**Errors:** `400` validation · `404` lead/mailbox not found

---

### 4.1b CRM — PA onboarding email preview

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/leads/:lead_id/pa-onboarding-email-preview` |
| **Auth** | CRM JWT · Permission: `LEADS` VIEW |

**Query params**

| Param | Required | Notes |
|-------|----------|-------|
| `onboarding_form_id` | Yes | From `GET /leads/onboarding-files` |
| `reliance_letter_id` | No | Optional reliance letter file |

**Response `200`:** `subject`, `message` / `message_body` (HTML), `to`, `onboarding_form.tokenized_url` (preview token only), `reliance_letter`, `preview_token_note`.

---

### 4.2 CRM — Send PA client login

Creates portal account, CRM client (PA firm), document rows, welcome email.

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/leads/:lead_id/send-client-login` |
| **Auth** | CRM JWT · Permission: `LEADS` CREATE |

**Request body:** none

**Response `200`**

```json
{
  "status": 200,
  "message": "PA client login sent successfully",
  "data": {
    "paClientId": "uuid",
    "paCode": "PA000001",
    "crmClientId": "uuid",
    "emailSent": true,
    "linkedOnboardingSubmissions": 1,
    "temporaryPassword": "abc123xyz"
  }
}
```

| Field | Notes |
|-------|-------|
| `linkedOnboardingSubmissions` | Onboarding submissions linked by lead and/or email |
| `temporaryPassword` | Only returned when `NODE_ENV !== 'production'` |

**Side effects:**
- Creates CRM `clients` row from lead email and name (if not already present)
- Creates `pa_clients` with `lead_id`, `client_id`
- Creates `pa_client_documents` (onboarding + reliance when sent)
- Links pre-login `order_form_submissions` by lead and email
- Maps PA onboarding submission data onto CRM client profile when available (before or after login)
- Enquiry status → `Converted`
- Lead `converted_to_client = true`
- Welcome email sent

**Errors:** `404` lead not found · `409` login already sent · `400` no email

---

### 4.3 PA Portal — Login

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/pa-portal/auth/login` |
| **Auth** | None |

**Request body**

```json
{
  "email": "contact@abcaccountants.com",
  "password": "temporary-or-changed-password"
}
```

**Response `200`**

```json
{
  "status": 200,
  "message": "Login successful",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "8h",
    "paClient": {
      "id": "uuid",
      "paCode": "PA000001",
      "firmName": "ABC Accountants",
      "contactName": "John Smith",
      "email": "contact@abcaccountants.com",
      "phone": "+353...",
      "mustChangePassword": true,
      "loginSentAt": "2026-06-02T10:00:00.000Z",
      "lastLoginAt": "2026-06-02T12:00:00.000Z"
    }
  }
}
```

**Errors:** `401` invalid credentials · `400` missing email/password

---

### 4.3b PA Portal — Forgot password (CRM-style OTP flow)

Same 4-step flow as CRM `POST /auth/forgot-password/*`. **No JWT required.**

| Step | Method | Path |
|------|--------|------|
| 1 | `POST` | `/pa-portal/auth/forgot-password/request-otp` |
| 2 | `POST` | `/pa-portal/auth/forgot-password/resend-otp` |
| 3 | `POST` | `/pa-portal/auth/forgot-password/verify-otp` |
| 4 | `POST` | `/pa-portal/auth/forgot-password/reset-password` |

**1. Request OTP**

```json
{ "email": "contact@abcaccountants.com" }
```

**Response `200`:** `{ "email", "otpExpiresIn", "resendCooldownSeconds" }`

**2. Resend OTP** — same body as step 1.

**3. Verify OTP**

```json
{
  "email": "contact@abcaccountants.com",
  "otp": "123456"
}
```

**Response `200`:** `{ "resetToken", "expiresIn", "email" }`

**4. Reset password**

```json
{
  "reset_token": "jwt-from-verify-step",
  "new_password": "new-secure-password"
}
```

Also accepts camelCase: `resetToken`, `newPassword`.

**Response `200`:** Password reset successfully. Clears `must_change_password`.

**Errors:** `404` no PA account · `400` invalid OTP / validation · `401` expired reset token · `429` rate limited

Use **`change-password`** (Section 7.7) only when the user is logged in and knows their current password (e.g. voluntary change after first login).

---

### 4.4 PA Portal — Profile

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/me` |
| **Auth** | PA portal JWT |

**Response `200`**

```json
{
  "status": 200,
  "message": "Profile retrieved successfully",
  "data": {
    "id": "uuid",
    "paCode": "PA000001",
    "firmName": "ABC Accountants",
    "contactName": "John Smith",
    "email": "contact@abcaccountants.com",
    "phone": "+353...",
    "mustChangePassword": false,
    "loginSentAt": "...",
    "lastLoginAt": "...",
    "documents": [
      {
        "id": "uuid",
        "documentType": "onboarding_form",
        "status": "submitted",
        "fileUrl": null,
        "fileName": null,
        "submittedAt": "2026-06-02T11:00:00.000Z",
        "reviewedAt": null,
        "reviewRemarks": null
      },
      {
        "id": "uuid",
        "documentType": "reliance_letter",
        "status": "pending",
        "fileUrl": null,
        "fileName": null,
        "submittedAt": null,
        "reviewedAt": null,
        "reviewRemarks": null
      }
    ]
  }
}
```

---

### 4.5 PA Portal — Overview

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/overview` |
| **Auth** | PA portal JWT |

**Response `200`**

```json
{
  "status": 200,
  "message": "Overview retrieved successfully",
  "data": {
    "totalManagedClients": 2,
    "totalOrders": 4,
    "activeOrders": 3,
    "pendingDocuments": 1,
    "unreadNotifications": 2,
    "documents": [ /* same shape as /me documents */ ]
  }
}
```

---

### 4.6 PA Portal — Upload signed reliance letter

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/pa-portal/reliance-letter/upload` |
| **Auth** | PA portal JWT |
| **Content-Type** | `multipart/form-data` **(recommended)** or `application/json` |

PA clients upload only the **Letter of Reliance**. The server resolves the document from the logged-in PA account (no `document_id` in the URL). Requires that a reliance letter was included when onboarding was sent (`send-reliance-letter` with `reliance_letter_id`).

**Option A — multipart file upload (recommended)**

| Field | Required | Notes |
|-------|----------|-------|
| `file` or `attachment` | Yes | PDF/document binary |
| `file_name` / `fileName` | No | Overrides original filename |

**Option B — JSON URL (legacy)**

```json
{
  "file_url": "https://cdn.example.com/signed-reliance.pdf",
  "file_name": "signed-reliance-letter.pdf"
}
```

| Field | Required |
|-------|----------|
| `file_url` / `fileUrl` | Yes (when no file part) |
| `file_name` / `fileName` | No |

**Response `200`**

```json
{
  "status": 200,
  "message": "Reliance letter uploaded successfully",
  "data": {
    "id": "uuid",
    "documentType": "reliance_letter",
    "status": "under_review",
    "fileUrl": "https://spaces.example.com/client-document/...",
    "fileName": "signed-reliance-letter.pdf",
    "submittedAt": "2026-06-02T12:00:00.000Z",
    "reviewedAt": null,
    "reviewRemarks": null,
    "crmClientDocumentId": "uuid"
  }
}
```

**Side effects:**
- File stored in DigitalOcean Spaces (`client-document` folder) when uploaded as multipart
- Row created/updated in CRM `client_documents` — visible via `GET /clients/:client_id/documents`
- PA activity log + notification created

**Errors:** `404` document not found · `400` wrong document type, missing file, or PA not linked to CRM client

---

### 4.8 CRM — List PA documents for client

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/clients/:client_id/pa-documents` |
| **Auth** | CRM JWT · Permission: `CLIENTS` VIEW |

Resolves PA account via `pa_clients WHERE client_id = :client_id`.

**Response `200`**

```json
{
  "status": 200,
  "message": "PA documents retrieved successfully",
  "data": {
    "paClientId": "uuid",
    "documents": [
      {
        "id": "uuid",
        "paClientId": "uuid",
        "documentType": "reliance_letter",
        "status": "under_review",
        "orderFormRequestId": null,
        "orderFormSubmissionId": null,
        "sentRelianceLetterId": "uuid",
        "fileUrl": "https://...",
        "fileName": "signed.pdf",
        "submittedAt": "...",
        "reviewedAt": null,
        "reviewedByUserId": null,
        "reviewRemarks": null,
        "createdAt": "...",
        "updatedAt": "..."
      }
    ]
  }
}
```

If not a PA CRM client: `{ "paClientId": null, "documents": [] }`

---

### 4.9 CRM — Review reliance letter

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/clients/:client_id/reliance-letter/review` |
| **Auth** | CRM JWT · Permission: `CLIENTS` EDIT |

Reviews the PA client's **Letter of Reliance** (resolved from `pa_client_documents` where `document_type = reliance_letter`). No `document_id` in the URL.

**Request body**

```json
{
  "decision": "approved",
  "remarks": "Reliance letter verified"
}
```

| Field | Values |
|-------|--------|
| `decision` / `status` | `approved` \| `rejected` |
| `remarks` / `review_remarks` | Optional |

**Response `200`**

```json
{
  "status": 200,
  "message": "Reliance letter reviewed successfully",
  "data": {
    "id": "uuid",
    "paClientId": "uuid",
    "documentType": "reliance_letter",
    "status": "approved",
    "fileUrl": "https://...",
    "fileName": "signed.pdf",
    "submittedAt": "...",
    "reviewedAt": "2026-06-02T14:00:00.000Z",
    "reviewedByUserId": "uuid",
    "reviewRemarks": "Reliance letter verified",
    "createdAt": "...",
    "updatedAt": "..."
  }
}
```

**Side effects:**
- Reliance letter approved → `clients.is_reliance_letter = true`
- PA activity log + notification to PA portal

**Errors:** `404` not PA client / document not found · `400` invalid decision or wrong status

---

## 5. Phase 2 — Onboarding

### 5.1 CRM — Onboarding form token (via send-reliance-letter)

Onboarding is sent through **`POST /leads/:lead_id/send-reliance-letter`** (Section 4.1), which creates `order_form_requests` with `request_type = onboarding_form`, `source = crm`, and appends a unique token to the New Client Application Form URL in the HTML email.

Use **`GET /leads/:lead_id/pa-onboarding-email-preview`** (Section 4.1b) to preview subject and HTML before sending.

**Removed:** `POST /leads/:lead_id/send-pa-onboarding-form` (consolidated into send-reliance-letter).

---

### 5.2 Public — Submit onboarding form

See [Section 8](#82-response-onboarding-form) for full submit payload.  
When `request_type = onboarding_form`: stores submission only — **no order or CRM client created**.

---

## 6. Phase 3 — PA orders & managed clients

### 6.1b PA Portal — List order forms

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/order-forms/list` |
| **Auth** | PA portal JWT |

Same data as CRM `GET /order-forms/list`, for use when creating a new order (`POST /pa-portal/order-form-requests`).

**Response `200`**

```json
{
  "status": 200,
  "message": "Order forms retrieved successfully",
  "data": [
    {
      "id": "uuid",
      "name": "Company Formation Order Form",
      "link": "https://gravityforms.example.com/...",
      "createdAt": "...",
      "updatedAt": "..."
    }
  ]
}
```

---

### 6.2 PA Portal — Create order form request (New Order)

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/pa-portal/order-form-requests` |
| **Auth** | PA portal JWT |

Creates `order_form_requests` with `source = pa_portal`, `request_type = order_form`.

**Request body — first order for a new company**

```json
{
  "form_id": "uuid-order-form",
  "formation_type": "company",
  "form_version": "v1"
}
```

**Request body — additional order for existing managed client**

```json
{
  "form_id": "uuid-order-form",
  "formation_type": "company",
  "managed_client_id": "uuid-managed-client-company-a",
  "form_version": "v1"
}
```

| Field | Required | Notes |
|-------|----------|-------|
| `form_id` / `formId` | Yes | From `GET /pa-portal/order-forms/list` |
| `formation_type` | No | Default `company`. Allowed: `company`, `branch`, `readymade`, `uk`, `express`, `business` |
| `managed_client_id` / `managedClientId` | No | Omit for new company; set to reuse Company A/B |
| `form_version` | No | Default `v1` |

**Response `201`**

```json
{
  "status": 201,
  "message": "Order form request created",
  "data": {
    "orderFormRequestId": "uuid",
    "token": "hex-token-string",
    "formationType": "company",
    "managedClientId": "uuid-or-null",
    "links": [
      {
        "id": "uuid",
        "name": "Company Formation Order Form",
        "link": "https://gravityforms.example.com/form?token=..."
      }
    ]
  }
}
```

Next step: submit via `POST /order-form-requests/submit` with the token.

**Errors:** `404` form/managed client not found · `400` missing `form_id` or no linked lead

---

### 6.2 Public — Submit PA order form

See [Section 8](#83-response-pa-portal-order-form).  
On submit:
- CRM client = **PA firm** (always existing)
- Managed client = reuse by ID, email dedupe, or create
- Orders get `pa_client_id`, `managed_client_id`, `ownership_type = pa`

---

### 6.3 PA Portal — List managed clients

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/managed-clients` |
| **Auth** | PA portal JWT |

**Query params**

| Param | Default | Max |
|-------|---------|-----|
| `page` | 1 | — |
| `limit` | 50 | 100 |

**Response `200`**

```json
{
  "status": 200,
  "message": "Managed clients retrieved successfully",
  "data": {
    "items": [
      {
        "id": "uuid",
        "clientCode": "MC000001",
        "displayName": "Company A Ltd",
        "companyName": "Company A Ltd",
        "email": "director@companya.com",
        "phone": "+353...",
        "status": "active",
        "orderCount": 3,
        "createdAt": "2026-06-02T10:00:00.000Z"
      }
    ],
    "meta": { "total": 2, "page": 1, "limit": 50 }
  }
}
```

---

### 6.4 PA Portal — Managed client detail

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/managed-clients/:managed_client_id` |
| **Auth** | PA portal JWT |

**Response `200`**

```json
{
  "status": 200,
  "message": "Managed client retrieved successfully",
  "data": {
    "id": "uuid",
    "clientCode": "MC000001",
    "displayName": "Company A Ltd",
    "companyName": "Company A Ltd",
    "email": "director@companya.com",
    "phone": "+353...",
    "status": "active",
    "orderCount": 3,
    "createdAt": "...",
    "orders": [
      {
        "id": "uuid",
        "orderCode": "ORD-10001",
        "orderType": "Formation",
        "status": "in_progress",
        "totalInvoice": 500.0,
        "createdAt": "..."
      },
      {
        "id": "uuid",
        "orderCode": "ORD-10002",
        "orderType": "Tax Registration",
        "status": "not_started",
        "totalInvoice": 200.0,
        "createdAt": "..."
      }
    ]
  }
}
```

---

### 6.5 PA Portal — List orders

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/orders` |
| **Auth** | PA portal JWT |

**Query params**

| Param | Default | Notes |
|-------|---------|-------|
| `scope` | `current` | `current` = active orders · `past` = completed/cancelled |
| `managed_client_id` / `managedClientId` | — | Filter to one managed client |
| `page` | 1 | |
| `limit` | 50 | Max 100 |

**Response `200`**

```json
{
  "status": 200,
  "message": "Orders retrieved successfully",
  "data": {
    "items": [
      {
        "id": "uuid",
        "orderCode": "ORD-10001",
        "orderType": "Formation",
        "status": "in_progress",
        "totalInvoice": 500.0,
        "invoiceStatus": "not_applicable",
        "paymentStatus": "not_required",
        "createdAt": "...",
        "managedClientId": "uuid",
        "managedClientName": "Company A Ltd",
        "managedCompanyName": "Company A Ltd"
      }
    ],
    "meta": { "total": 4, "page": 1, "limit": 50 }
  }
}
```

---

### 6.6 PA Portal — Order detail (read-only)

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/orders/:order_id` |
| **Auth** | PA portal JWT |

Returns full order object (same as CRM `GET /orders/:id`) only if `orders.pa_client_id` matches logged-in PA.

**Response `200`** — key PA fields (full object includes `services`, stages metadata, etc.):

```json
{
  "status": 200,
  "message": "Order retrieved successfully",
  "data": {
    "id": "uuid",
    "orderCode": "ORD-10001",
    "clientId": "uuid-pa-firm-crm-client",
    "leadId": "uuid",
    "ownershipType": "pa",
    "paClientId": "uuid",
    "managedClientId": "uuid",
    "orderType": "Formation",
    "status": "In Progress",
    "statusKey": "in_progress",
    "totalInvoice": 500.0,
    "managedClient": {
      "id": "uuid",
      "clientCode": "MC000001",
      "displayName": "Company A Ltd",
      "companyName": "Company A Ltd",
      "email": "director@companya.com",
      "phone": "+353...",
      "status": "active"
    },
    "paFirm": {
      "id": "uuid",
      "paCode": "PA000001",
      "firmName": "ABC Accountants",
      "contactName": "John Smith",
      "email": "contact@abcaccountants.com"
    },
    "services": [ "/* embedded order services */" ],
    "isDigitalPack": false,
    "pdfPackSentType": null,
    "revisionCount": 0,
    "revisionNumber": null
  }
}
```

---

### 6.7 CRM — Get order (with PA context)

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/orders/:order_id` |
| **Auth** | CRM JWT |

Same response shape as [6.6](#66-pa-portal--order-detail-read-only). Staff see PA firm as CRM client plus `managedClient` for the end company.

---

## 7. Phase 4 — Stages, recurring, notifications, password

### 7.1 PA Portal — List order services

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/orders/:order_id/services` |
| **Auth** | PA portal JWT |

**Response `200`**

```json
{
  "status": 200,
  "message": "Order services retrieved successfully",
  "data": [
    {
      "id": "uuid",
      "orderId": "uuid",
      "serviceKey": "company_formation",
      "serviceName": "Company Formation",
      "serviceType": "one_off",
      "status": "in_progress",
      "assignedToUserId": "uuid",
      "assignedToName": "Staff Name",
      "isActive": true
    }
  ]
}
```

---

### 7.2 PA Portal — Service stages (read-only)

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/orders/:order_id/services/:service_id/stages` |
| **Auth** | PA portal JWT |

PA users can **view** stages only; CRM staff retain full edit access.

**Response `200`**

```json
{
  "status": 200,
  "message": "Service stages retrieved successfully",
  "data": {
    "stages": [
      {
        "id": "uuid",
        "orderServiceId": "uuid",
        "stageKey": "documents_received",
        "stageName": "Documents Received",
        "status": "completed",
        "sortOrder": 1,
        "isShown": true,
        "startedAt": "...",
        "completedAt": "..."
      }
    ],
    "menus": []
  }
}
```

---

### 7.3 PA Portal — Recurring services

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/recurring-services` |
| **Auth** | PA portal JWT |

**Query:** `page`, `limit`

**Response `200`**

```json
{
  "status": 200,
  "message": "Recurring services retrieved successfully",
  "data": {
    "items": [
      {
        "id": "uuid",
        "status": "active",
        "displayName": "Registered Office",
        "productCode": "REG_OFFICE",
        "billingCycle": "annual",
        "nextBillingAt": "2027-01-01",
        "unitPrice": 299.0,
        "currency": "EUR",
        "orderId": "uuid",
        "orderCode": "ORD-10001",
        "managedClientName": "Company A Ltd",
        "managedCompanyName": "Company A Ltd"
      }
    ],
    "meta": { "total": 1, "page": 1, "limit": 50 }
  }
}
```

---

### 7.4 PA Portal — List notifications

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/pa-portal/notifications` |
| **Auth** | PA portal JWT |

**Query**

| Param | Notes |
|-------|-------|
| `unread_only` / `unreadOnly` | `true` = unread only |
| `page`, `limit` | Pagination |

**Response `200`**

```json
{
  "status": 200,
  "message": "Notifications retrieved successfully",
  "data": {
    "items": [
      {
        "id": "uuid",
        "paClientId": "uuid",
        "title": "Order created",
        "message": "A new order has been created for your managed client.",
        "type": "order_created",
        "referenceType": "order",
        "referenceId": "uuid",
        "isRead": false,
        "createdAt": "...",
        "readAt": null
      }
    ],
    "meta": { "page": 1, "limit": 50 }
  }
}
```

**Notification `type` examples:** `order_created`, `managed_client_created`, `onboarding_submitted`, `reliance_uploaded`, `document_approved`, `document_rejected`, `info`

---

### 7.5 PA Portal — Mark notification read

| | |
|---|---|
| **Method** | `PATCH` |
| **Path** | `/pa-portal/notifications/:notification_id/read` |
| **Auth** | PA portal JWT |

**Request body:** none

**Response `200`**

```json
{
  "status": 200,
  "message": "Notification marked as read",
  "data": {
    "id": "uuid",
    "paClientId": "uuid",
    "title": "Order created",
    "message": "...",
    "type": "order_created",
    "referenceType": "order",
    "referenceId": "uuid",
    "isRead": true,
    "createdAt": "...",
    "readAt": "2026-06-02T15:00:00.000Z"
  }
}
```

---

### 7.6 PA Portal — Mark all notifications read

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/pa-portal/notifications/read-all` |
| **Auth** | PA portal JWT |

**Request body:** none

**Response `200`**

```json
{
  "status": 200,
  "message": "All notifications marked as read",
  "data": { "updated": true }
}
```

---

### 7.7 PA Portal — Change password (authenticated)

Use when the user is **logged in** and knows their current password. For forgotten passwords, use **Section 4.3b** (`forgot-password` flow).

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/pa-portal/auth/change-password` |
| **Auth** | PA portal JWT |

**Request body**

```json
{
  "current_password": "old-password",
  "new_password": "new-secure-password"
}
```

| Field | Notes |
|-------|-------|
| `new_password` | Minimum 8 characters |
| `current_password` / `currentPassword` | Required |

**Response `200`**

```json
{
  "status": 200,
  "message": "Password changed successfully",
  "data": { "changed": true }
}
```

**Errors:** `401` wrong current password · `400` password too short

---

## 8. Public — Order form submit

### 8.1 Submit (token)

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/order-form-requests/submit` |
| **Auth** | None |

Used by Gravity Forms webhook for:
- Onboarding forms (`request_type = onboarding_form`)
- PA portal orders (`source = pa_portal`)
- Standard CRM orders (`source = crm`)

Token can be in body or `Authorization: Bearer <token>`.

**Request body**

```json
{
  "token": "hex-token-from-email-or-portal",
  "form_version": "v1",
  "formation_type": "company",
  "meta_json": {
    "email": "director@companya.com",
    "company_name": "Company A Ltd",
    "contact_name": "Jane Director",
    "phone": "+353...",
    "directors": [],
    "shareholders": []
  }
}
```

Alternative: flat Gravity webhook fields (without `meta_json` wrapper).  
Token field can be omitted if sent as Bearer token.

### 8.2 Response — Onboarding form

**`200`**

```json
{
  "status": 200,
  "message": "Order form submitted successfully",
  "data": {
    "submitted": true,
    "requestType": "onboarding_form",
    "submissionId": "uuid",
    "orderFormRequestId": "uuid",
    "leadId": "uuid",
    "paClientId": "uuid-or-null"
  }
}
```

| Field | Notes |
|-------|-------|
| `paClientId` | Set if portal account exists or matched by submit email; else `null` until login sent |

**Side effects:** Enquiry → `Onboarding Received`. If `paClientId` known, onboarding document → `submitted`.

### 8.3 Response — PA portal order form

**`200`**

```json
{
  "status": 200,
  "message": "Order form submitted successfully",
  "data": {
    "submitted": true,
    "submissionId": "uuid",
    "orderFormRequestId": "uuid",
    "leadId": "uuid",
    "clientId": "uuid-pa-firm-crm-client",
    "orderId": "uuid",
    "orderCode": "ORD-10001",
    "splitOrderIds": [],
    "servicesCreated": 2,
    "formationType": "company",
    "formVersion": "v1"
  }
}
```

**Backend (not in response):**
- `orders.pa_client_id`, `orders.managed_client_id`, `orders.ownership_type = pa`
- Managed client: reuse by `managed_client_id` → email dedupe → create
- Lead status **not** re-converted (PA firm lead already converted)

### 8.4 Response — Standard CRM order form

Same shape as [8.3](#83-response--pa-portal-order-form).  
`clientId` may be newly created. `ownership_type` remains `crm`. No `managed_client_id`.

### 8.5 Token-less submit (unlinked)

When **no token** is provided, standard unlinked intake runs (not PA-specific):

**Response `202`**

```json
{
  "status": 202,
  "message": "Order form accepted for processing",
  "data": {
    "unlinkedId": "uuid",
    "status": "pending"
  }
}
```

### 8.6 Submit errors

| Status | Reason |
|--------|--------|
| `400` | Invalid / expired / already-submitted token |
| `400` | Validation errors on meta |
| `500` | Pipeline failure |

---

## 9. Supporting CRM APIs

These are not PA-specific but required during staff onboarding / order setup.

### 9.1 List onboarding brochure files

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/leads/onboarding-files` |
| **Auth** | CRM JWT · `LEADS` VIEW |

Returns brochure files in `onboarding` folder for `send-reliance-letter` attachments.

---

### 9.2 List Gravity order forms

| | |
|---|---|
| **Method** | `GET` |
| **Path** | `/order-forms/list` |
| **Auth** | CRM JWT · `CLIENTS` or `ORDERS` VIEW |

**Response `200`**

```json
{
  "status": 200,
  "message": "Order forms retrieved successfully",
  "data": [
    {
      "id": "uuid",
      "name": "Company Formation Order Form",
      "link": "https://gravityforms.example.com/...",
      "createdAt": "...",
      "updatedAt": "..."
    }
  ]
}
```

Used for `form_id` in:
- `POST /pa-portal/order-form-requests`

PA portal clients should use **`GET /pa-portal/order-forms/list`** (PA JWT). CRM staff continue to use this endpoint.

---

### 9.3 Upload file (staff)

| | |
|---|---|
| **Method** | `POST` |
| **Path** | `/uploads/:folder` |
| **Auth** | CRM JWT |
| **Body** | `multipart/form-data` field `file` |

**Response `201`**

```json
{
  "status": 201,
  "message": "File uploaded successfully",
  "data": {
    "id": "uuid",
    "folder": "brochure",
    "fileName": "signed.pdf",
    "url": "https://cdn.../signed.pdf",
    "key": "..."
  }
}
```

Use multipart upload on `POST /pa-portal/reliance-letter/upload` (recommended). JSON `file_url` remains supported for pre-uploaded files.

---

## 10. Complete API index

| # | Phase | Method | Path | Auth |
|---|-------|--------|------|------|
| 1 | 1 | POST | `/leads/:lead_id/send-reliance-letter` | CRM |
| 1b | 1 | GET | `/leads/:lead_id/pa-onboarding-email-preview` | CRM |
| 2 | 1 | POST | `/leads/:lead_id/send-client-login` | CRM |
| 3 | 1 | POST | `/pa-portal/auth/login` | None |
| 3a | 1 | POST | `/pa-portal/auth/forgot-password/request-otp` | None |
| 3b | 1 | POST | `/pa-portal/auth/forgot-password/resend-otp` | None |
| 3c | 1 | POST | `/pa-portal/auth/forgot-password/verify-otp` | None |
| 3d | 1 | POST | `/pa-portal/auth/forgot-password/reset-password` | None |
| 4 | 1 | GET | `/pa-portal/me` | PA |
| 5 | 1 | GET | `/pa-portal/overview` | PA |
| 6 | 1 | POST | `/pa-portal/reliance-letter/upload` | PA |
| 7 | 1 | GET | `/clients/:client_id/pa-documents` | CRM |
| 8 | 1 | POST | `/clients/:client_id/reliance-letter/review` | CRM |
| 11 | 2–3 | POST | `/order-form-requests/submit` | None |
| 12 | 3 | POST | `/pa-portal/order-form-requests` | PA |
| 12b | 3 | GET | `/pa-portal/order-forms/list` | PA |
| 13 | 3 | GET | `/pa-portal/managed-clients` | PA |
| 14 | 3 | GET | `/pa-portal/managed-clients/:managed_client_id` | PA |
| 15 | 3 | GET | `/pa-portal/orders` | PA |
| 16 | 3 | GET | `/pa-portal/orders/:order_id` | PA |
| 17 | 3 | GET | `/orders/:order_id` | CRM |
| 18 | 4 | GET | `/pa-portal/orders/:order_id/services` | PA |
| 19 | 4 | GET | `/pa-portal/orders/:order_id/services/:service_id/stages` | PA |
| 20 | 4 | GET | `/pa-portal/recurring-services` | PA |
| 21 | 4 | GET | `/pa-portal/notifications` | PA |
| 22 | 4 | PATCH | `/pa-portal/notifications/:notification_id/read` | PA |
| 23 | 4 | POST | `/pa-portal/notifications/read-all` | PA |
| 24 | 4 | POST | `/pa-portal/auth/change-password` | PA |

**Supporting:** `GET /leads/onboarding-files` · `GET /pa-portal/order-forms/list` · `POST /uploads/:folder`

---

## 11. Example scenarios

### Scenario A — Full PA onboarding (staff → portal)

```
1. POST /leads/:id/send-reliance-letter          (tokenised app form + optional reliance)
2. POST /order-form-requests/submit          (onboarding_form token)
3. POST /leads/:id/send-client-login
5. POST /pa-portal/auth/login
6. POST /pa-portal/auth/change-password
7. GET  /pa-portal/me                        (onboarding: submitted)
8. POST /pa-portal/reliance-letter/upload   (signed reliance letter)
9. POST /clients/:id/reliance-letter/review (CRM approves)
```

### Scenario B — Company A: 3 orders, Company B: 1 order

```
# Company A — Order 1 (new managed client)
POST /pa-portal/order-form-requests
  { "form_id": "uuid" }
POST /order-form-requests/submit
  { "token": "...", "meta_json": { "email": "director@companya.com", "company_name": "Company A Ltd", ... } }
→ Creates managed client MC000001 + Order ORD-10001

# Company A — Order 2 (explicit managed client)
POST /pa-portal/order-form-requests
  { "form_id": "uuid", "managed_client_id": "mc-a-uuid" }
POST /order-form-requests/submit → Order ORD-10002 on same managed client

# Company A — Order 3 (email dedupe — no managed_client_id needed)
POST /pa-portal/order-form-requests
  { "form_id": "uuid" }
POST /order-form-requests/submit
  { "token": "...", "meta_json": { "email": "director@companya.com", ... } }
→ Reuses MC000001 by email + Order ORD-10003

# Company B — Order 1 (new managed client)
POST /pa-portal/order-form-requests
  { "form_id": "uuid" }
POST /order-form-requests/submit
  { "meta_json": { "email": "admin@companyb.com", "company_name": "Company B Ltd", ... } }
→ Creates MC000002 + Order ORD-10004

# View hierarchy
GET /pa-portal/managed-clients/:mc-a-uuid  → Company A + Orders 1,2,3
GET /pa-portal/managed-clients/:mc-b-uuid  → Company B + Order 1
GET /orders/:order_id                      → CRM sees paFirm + managedClient
```

### Scenario C — PA views order progress (read-only)

```
GET /pa-portal/orders
GET /pa-portal/orders/:order_id
GET /pa-portal/orders/:order_id/services
GET /pa-portal/orders/:order_id/services/:service_id/stages
GET /pa-portal/recurring-services
```

---

*Last updated: reflects migrations 191–193 and complete Phase 1–4 implementation.*
