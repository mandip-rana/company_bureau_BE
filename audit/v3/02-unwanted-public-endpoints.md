# Unwanted / Public HTTP Endpoints — Security Audit (v3)

**Audit date:** 2026-07-20  
**Commit:** `b9ed673a01449c8d91fc186be38de8da7a5a8030`  
**Branch:** `audit/v3`  
**Previous audit:** v2 `unknown` — see [CHANGELOG.md](./CHANGELOG.md)  

---

## Findings

### PUB-001 — Shared JWT Secret Across Two Distinct Auth Planes (CRM users vs PA Portal clients)

| Field | Value |
|-------|-------|
| **Severity** | Critical |
| **Evidence** | src/modules/auth/jwt.service.js (lines 8-20); src/modules/pa-portal/pa-portal-jwt.service.js (lines 7-19); src/middleware/auth.middleware.js (lines 10-44); src/middleware/pa-portal-auth.middleware.js (lines 5-22) |
| **Recommendation** | Both planes sign tokens with the same JWT_SECRET (jwtConfig.accessToken.secret) but rely solely on a 'type' claim to distinguish them. authMiddleware does not reject tokens where decoded.type === 'pa_portal', and paPortalAuthMiddleware does not reject tokens where type is absent (regular CRM access tokens). Introduce separate secrets (e.g. PA_PORTAL_JWT_SECRET) for the PA portal plane, enforce that each middleware rejects any token whose 'type' claim does not match the expected plane, and verify the issuer/audience claims. |
| **Status** | New |
| **Related** | — |

### PUB-002 — PA Portal Token Accepted by CRM authMiddleware (Cross-Plane Token Confusion)

| Field | Value |
|-------|-------|
| **Severity** | Critical |
| **Evidence** | src/middleware/auth.middleware.js (lines 23-36); src/modules/pa-portal/pa-portal-jwt.service.js (lines 7-28) |
| **Recommendation** | authMiddleware only checks that the JWT is structurally valid and verifies with the shared secret; it does not inspect the 'type' claim. A PA portal token (type='pa_portal') will therefore pass authMiddleware and grant access to every CRM route protected only by authMiddleware (no RBAC check). Add an explicit assertion in authMiddleware that decoded.type is NOT 'pa_portal' (or enforce a positive type claim of 'access'). Mirror this fix in paPortalAuthMiddleware to reject non-pa_portal tokens. |
| **Status** | New |
| **Related** | — |

### PUB-003 — POST /api/v1/aml/authenticate — Unauthenticated AML Token Issuance

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js (line 38) |
| **Recommendation** | This endpoint has no middleware at all and presumably issues or validates AML credentials. Protect it with at minimum authMiddleware and preferably a requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE) guard so only authorised CRM users can trigger AML authentication flows. |
| **Status** | New |
| **Related** | — |

### PUB-004 — Outlook Webhook Endpoints Fully Public (No Auth, No Signature Verification)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/outlook/outlook.routes.js (lines 16-17) |
| **Recommendation** | POST and GET /api/v1/outlook/webhooks/graph have an empty middleware array. Microsoft Graph webhook calls carry a validationToken or client-state secret. Add a middleware that validates the client state secret (constant-time comparison) before processing the payload. Without this, any external party can inject arbitrary webhook events. |
| **Status** | New |
| **Related** | — |

### PUB-005 — Outlook Auth/Status and Permissions Endpoints Fully Public

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/outlook/outlook.routes.js (lines 18, 21, 29) |
| **Recommendation** | GET /api/v1/outlook/health, GET /api/v1/outlook/auth/status, and GET /api/v1/outlook/permissions expose integration state and OAuth configuration without any authentication. At minimum apply authMiddleware; auth/status and permissions likely warrant an admin-level RBAC check as they may reveal OAuth client configuration. |
| **Status** | New |
| **Related** | — |

### PUB-006 — POST /api/v1/docusign/webhook Protected by CRM authMiddleware Instead of Webhook Signature Guard

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/docusign/docusign.routes.js (line 7) |
| **Recommendation** | DocuSign webhooks are sent by DocuSign's servers with an HMAC signature, not a CRM Bearer token. Replacing authMiddleware with a docusign-specific HMAC signature validation middleware means legitimate DocuSign callbacks will fail while the current setup would accept any valid CRM user token or a crafted request. Implement a dedicated webhookGuard for DocuSign (similar to amlWebhookGuard) and remove authMiddleware from this route. |
| **Status** | New |
| **Related** | — |

### PUB-007 — Dropdown Endpoints Fully Public — May Expose Internal Enumeration Data

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/dropdowns/dropdown.routes.js (lines 6-8) |
| **Recommendation** | GET /api/v1/dropdowns/list, /dropdowns/sub-services, and /dropdowns/:key have no middleware. If these return internal business-specific enumeration values (service types, status codes, etc.) they should at minimum require authMiddleware so unauthenticated callers cannot enumerate internal data. Evaluate whether public access is intentional. |
| **Status** | New |
| **Related** | — |

### PUB-008 — Order Form Prefill and Price Endpoints Fully Public — Potential Business-Logic Data Leakage

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.routes.js (lines 14, 16) |
| **Recommendation** | GET /api/v1/order-forms/prefill and GET /api/v1/order-forms/price have no middleware. If these return client-specific pricing, prefilled personal data, or service configuration, they should require at minimum authMiddleware. Confirm whether intentionally public (e.g. for client-facing forms), and if so ensure responses contain no internal data. |
| **Status** | New |
| **Related** | — |

### PUB-009 — POST /api/v1/order-form-requests/submit Fully Public — Unauthenticated Order Submission

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.routes.js (line 7) |
| **Recommendation** | This endpoint has no middleware and accepts form submissions that likely create or mutate order-form-request records. If this is intentionally a public-facing submission endpoint (e.g. linked from a client email), ensure strict input validation, rate-limiting, and CSRF protection. If it is an internal endpoint, add authMiddleware. |
| **Status** | New |
| **Related** | — |

### PUB-010 — Duplicate Route Registration for GET /api/v1/outlook-mail/connect (One Public, One Protected)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/email/outlook.routes.js (line 28); src/modules/email/outlook.routes.js (line 30) |
| **Recommendation** | The same GET path /api/v1/outlook-mail/connect is registered twice — once with no middleware (line 28) and once with authMiddleware + requirePermission (line 30). Express resolves to the first matching handler, meaning the protected registration is dead code and the route is effectively public. Remove the unauthenticated registration and keep only the protected one. |
| **Status** | New |
| **Related** | — |

### PUB-011 — OAuth Callback and Config Endpoints Publicly Accessible

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook.routes.js (lines 36-37) |
| **Recommendation** | GET /api/v1/outlook-mail/callback and GET /api/v1/outlook-mail/oauth-config have no middleware. The callback receives OAuth authorization codes which must be kept confidential; add CSRF state-parameter validation at minimum. The oauth-config endpoint may expose client IDs/redirect URIs and should be protected by authMiddleware. |
| **Status** | New |
| **Related** | — |

### PUB-012 — Email Open Tracking Pixels Fully Public — Acceptable But Should Be Noted

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/modules/email-campaigns/email-campaigns.routes.js (lines 11-12) |
| **Recommendation** | GET /api/v1/email-campaigns/track/open/:token and /track/open/:token.gif are intentionally public (required for pixel tracking). Ensure the token is opaque and cannot be enumerated to extract recipient information, and that the handler does not leak internal data in its response. |
| **Status** | New |
| **Related** | — |

### PUB-013 — PATCH/POST /api/v1/outlook-mail/…/messages/:messageId/read Missing RBAC Permission Check

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook.routes.js (lines 107-108) |
| **Recommendation** | PATCH and POST mark-as-read endpoints only have authMiddleware with no requirePermission guard, while adjacent message operations (delete, restore, reply) do require RBAC. Add requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT) for consistency and to prevent any authenticated user from marking messages read across mailboxes. |
| **Status** | New |
| **Related** | — |

### PUB-014 — POST /api/v1/orders/:order_id/services/:service_id/documents Missing RBAC Permission Check

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.routes.js (lines 92-98) |
| **Recommendation** | This document upload endpoint only has authMiddleware and the multer upload middleware — no requirePermission check — while the adjacent GET for the same resource requires RBAC_SECTIONS.ORDERS VIEW. Add requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE) before the upload middleware. |
| **Status** | New |
| **Related** | — |

### PUB-015 — POST /api/v1/orders/:order_id/services/:service_id/readymade-company/confirm-sold Missing RBAC

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.routes.js (line 295) |
| **Recommendation** | This state-mutating endpoint has only authMiddleware but no requirePermission check. Selling/confirming a readymade company is a significant business action. Add requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT) to prevent any authenticated user from triggering this action. |
| **Status** | New |
| **Related** | — |

### PUB-016 — Document Template Create/List Routes Missing RBAC Permission Checks

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-templates.routes.js (lines 8-9) |
| **Recommendation** | POST /api/v1/templates/create and GET /api/v1/templates/list have only authMiddleware. Template creation is a privileged administrative action. Apply appropriate requirePermission guards (e.g. SETTINGS or a dedicated TEMPLATES section) to both endpoints. |
| **Status** | New |
| **Related** | — |

### PUB-017 — Readymade Company CRUD Routes Missing RBAC Permission Checks

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.routes.js (lines 8-14) |
| **Recommendation** | All readymade company endpoints (create, list, search, director-history, delete, get, update) have only authMiddleware with no requirePermission guards. Add appropriate RBAC checks — at minimum separate VIEW from CREATE/EDIT/DELETE actions. |
| **Status** | New |
| **Related** | — |

### PUB-018 — Shelf Director CRUD Routes Missing RBAC Permission Checks

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/shelf-directors/shelf-director.routes.js (lines 8-14) |
| **Recommendation** | All shelf-director endpoints have only authMiddleware. Shelf directors are financial/legal entities; add requirePermission checks to restrict creation, update, and deletion to privileged roles. |
| **Status** | New |
| **Related** | — |

### PUB-019 — Commission /access and /me Routes Missing RBAC Scoping

| Field | Value |
|-------|-------|
| **Severity** | Low |
| **Evidence** | src/modules/commission/commission.routes.js (lines 13, 16) |
| **Recommendation** | GET /api/v1/commission/access and /api/v1/commission/me have only authMiddleware. While these are user-scoped endpoints, they should have at minimum an explicit requirePermission guard to ensure only users with commission visibility can access their own data, preventing information disclosure if RBAC roles are misconfigured. |
| **Status** | New |
| **Related** | — |

### PUB-020 — Activities, Dashboard, Departments, Services, Telephony, Xero, CRO Routes Missing RBAC

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/activities/activities.routes.js (line 5); src/modules/dashboard/dashboard.routes.js (line 5); src/modules/departments/departments.routes.js (lines 13-15); src/modules/services/services.routes.js (lines 7-12); src/integrations/telephony/telephony.routes.js (lines 5-7); src/integrations/xero/xero.routes.js (lines 5-7); src/integrations/cro/cro.routes.js (lines 5-7) |
| **Recommendation** | Multiple authenticated-only endpoints cover sensitive business data (call initiation, invoice sync, company director lookups, dashboard KPIs) but have no requirePermission guard. Any authenticated user — including low-privilege PA portal users if cross-plane token confusion exists — can access these. Apply appropriate RBAC section/action guards to each group. |
| **Status** | New |
| **Related** | — |

### PUB-021 — Legacy 'admin' Role Bypasses All RBAC Checks

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.middleware.js (line 29) |
| **Recommendation** | The RBAC middleware short-circuits with next() for any JWT containing role='admin', bypassing all permission checks. This legacy bypass means a compromised or forged token with role='admin' grants unrestricted access to every protected route. Migrate to the Matrix RBAC role-ID system for all users including admins, or at minimum enforce that the 'admin' role value can only be set server-side and document the bypass explicitly. |
| **Status** | New |
| **Related** | — |

### PUB-022 — AML Webhook Guard Uses String Equality (Timing-Attack Vulnerable) Secret Comparison

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/aml/aml.routes.js (line 31); src/integrations/aml/aml.routes.js (line 44) |
| **Recommendation** | The semgrep finding confirms string comparison (===) is used in the amlWebhookGuard. Replace the equality comparison with crypto.timingSafeEqual() to prevent timing-based secret extraction. The same pattern should be verified in callsWebhookGuard. |
| **Status** | New |
| **Related** | — |

### PUB-023 — set-password, reset-password, and refresh Token Types Signed with Same Secret as Access Tokens

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/jwt.service.js (lines 67-90); src/modules/auth/jwt.service.js (lines 92-104) |
| **Recommendation** | signSetPasswordToken and signResetPasswordToken use jwtConfig.accessToken.secret (JWT_SECRET), the same secret as regular access tokens. A set-password or reset-password token's 'type' claim is the only thing preventing it from being used as an access token if authMiddleware does not check the type. Ensure authMiddleware explicitly rejects tokens with type='set_password' or type='reset_password', or use dedicated secrets for these token types. |
| **Status** | New |
| **Related** | — |

### PUB-024 — Hardcoded Credentials in Repository Files (Semgrep Findings)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/database/repositories/password-reset-otp.repository.js (line 5); src/database/repositories/user.repository.js (lines 17, 19); src/database/repositories/role.repository.js (line 6) |
| **Recommendation** | Semgrep identified hardcoded password and username literals in repository files. Remove all hardcoded credentials and replace with environment variable references. Rotate any credentials that were previously hardcoded and may have been exposed in source control. |
| **Status** | New |
| **Related** | — |

### PUB-025 — XSS in AML Route Handler — User Input Reflected in Response

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js (line 199) |
| **Recommendation** | Semgrep identified untrusted user input reflected directly in a response at line 199 of aml.routes.js, which can cause reflected XSS. Sanitize or encode all user-controlled values before including them in HTTP responses. Use a Content-Security-Policy header and ensure API responses use application/json content type. |
| **Status** | New |
| **Related** | — |

### PUB-026 — Dependency Vulnerabilities — High/Critical Severity npm Packages

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json (line 0) |
| **Recommendation** | npm audit reports multiple high-severity vulnerabilities including: @mapbox/node-pre-gyp, basic-ftp path traversal, flatted DoS, form-data CRLF injection, lodash code injection via template, minimatch ReDoS, multer DoS, nodemailer domain confusion, path-to-regexp ReDoS, picomatch injection, socket.io unbounded attachments, systeminformation command injection, node-tar path traversal, and ws memory disclosure. Run 'npm audit fix' and update all affected packages. For packages without available fixes, evaluate mitigating controls or replacements. |
| **Status** | New |
| **Related** | — |

### PUB-027 — 'no-undef' — isValidId Used Without Import in thread.controller.js (Runtime Crash Risk)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/threads/thread.controller.js (line 325) |
| **Recommendation** | ESLint reports isValidId is used but not defined at line 325 of thread.controller.js. This will throw a ReferenceError at runtime when the affected code path is reached, effectively causing a denial of service on that endpoint. Import or define isValidId before use. |
| **Status** | New |
| **Related** | — |

### PUB-028 — Constant Condition in email-campaign.service.js — Dead or Incorrect Logic Branch

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js (line 1222) |
| **Recommendation** | ESLint reports an 'unexpected constant condition' at line 1222. Constant conditions in service logic indicate either dead code (one branch never executes) or a logic bug that may cause incorrect campaign processing. Review and fix the condition. |
| **Status** | New |
| **Related** | — |

### PUB-029 — Empty catch/block Statements Silently Swallow Errors

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js (line 53); src/modules/tasks/task-automation.service.js (line 1714) |
| **Recommendation** | Empty block statements (empty catch blocks) silently discard exceptions, making failures invisible and potentially leaving the application in an inconsistent state. Add at minimum error logging in each empty block, and determine whether the exception should propagate. |
| **Status** | New |
| **Related** | — |

