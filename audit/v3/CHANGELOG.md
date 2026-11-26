# Audit changelog

## v3 (2026-07-20, `b9ed673`) vs v2 (`unknown`)

### Summary

| Metric | Previous | Current | Delta |
|--------|----------|---------|-------|
| **Commit** | `unknown` | `b9ed673` | — |
| **Branch** | v2 | v3 | — |

### Resolved in this version

None of the v2 findings were remediated in code during this delta. All previous items remain **Still Open** unless listed as **Extended** or **Worsened** below.

---

## GDPR findings

| ID | Previous status | Current status | Notes |
|----|-----------------|-----------------|-------|
| GDPR-001 | — | New | Multiple unauthenticated endpoints expose internal state or trigger sensitive operations |
| GDPR-002 | — | New | AML authenticate endpoint is completely unauthenticated with no middleware |
| GDPR-003 | — | New | DocuSign webhook accepts personal data from internet with only authMiddleware (no webhook signature validation) |
| GDPR-004 | — | New | Email open-tracking pixel endpoints log recipient behaviour without consent mechanism |
| GDPR-005 | — | New | Mailchimp integration transfers personal data to a third-party processor without documented GDPR safeguards visible in code |
| GDPR-006 | — | New | Xero integration transfers financial personal data cross-border without documented safeguards |
| GDPR-007 | — | New | CRO director lookup transfers personal data to an external registry without data minimisation controls |
| GDPR-008 | — | New | AML IDV session data and identity verification certificates are special-category data — no erasure or portability API exists |
| GDPR-009 | — | New | No data subject rights API endpoints (erasure, access, portability, rectification) exist in the entire route inventory |
| GDPR-010 | — | New | No data retention / purge schedule is implemented — personal data kept indefinitely |
| GDPR-011 | — | New | Telephony integration stores call records containing personal data without visible retention controls or data minimisation |
| GDPR-012 | — | New | Order form submission endpoint accepts PII without authentication, rate-limiting, or CSRF protection |
| GDPR-013 | — | New | accessToken URL parameter in assessment routes exposes sensitive token in server logs and browser history |
| GDPR-014 | — | New | PA Portal JWT shares the same secret as the main application JWT — token confusion risk |
| GDPR-015 | — | New | Hardcoded credentials/passwords detected in repository source files |
| GDPR-016 | — | New | Document upload endpoints lack RBAC permission checks on order service document creation |
| GDPR-017 | — | New | Outlook Graph webhook endpoints have no authentication — arbitrary callers can inject email events |
| GDPR-018 | — | New | Email campaign tracking stores behavioural data (open events) — no consent mechanism or suppression list integration visible |
| GDPR-019 | — | New | auth.middleware.js leaks development hints in non-production environments via JSON error response |
| GDPR-020 | — | New | RBAC admin bypass: JWT role 'admin' completely bypasses all permission checks |
| GDPR-021 | — | New | No Privacy Notice / consent capture mechanism visible in any route |
| GDPR-022 | — | New | Semgrep XSS finding: unvalidated user input reflected in AML certificate response |
| GDPR-023 | — | New | Timing attack vulnerability in AML webhook signature comparison |
| GDPR-024 | — | New | follow-redirects leaks authentication headers to cross-domain redirects — risk of credential/PII exfiltration |
| GDPR-025 | — | New | Nodemailer vulnerability: email sent to unintended domain — risk of PII disclosure |
| GDPR-026 | — | New | form-data CRLF injection — risk of manipulated multipart payloads containing personal data |
| GDPR-027 | — | New | Multer DoS via uncontrolled recursion — risk of availability impact on document upload endpoints |
| GDPR-028 | — | New | PA Portal lacks data deletion capability for PA client personal data |
| GDPR-029 | — | New | Observability / request-trace endpoints may expose personal data in stored request logs |
| GDPR-030 | — | New | Auth events stored in observability module — personal data (email/userId) in audit log without defined retention |
| GDPR-031 | — | New | Readymade companies and shelf directors store personal data (director names/DOB) without RBAC permission controls |
| GDPR-032 | — | New | Document templates and generated documents endpoints lack fine-grained RBAC |
| GDPR-033 | — | New | Weak random number generator used in AML retry logic |
| GDPR-034 | — | New | Commission endpoints expose staff salary/commission personal data without fine-grained access controls |
| GDPR-035 | — | New | Activities endpoint returns cross-entity personal data without RBAC permission check |
| GDPR-036 | — | New | Dashboard endpoint returns aggregated personal data without RBAC permission check |
| GDPR-037 | — | New | Departments and agents endpoints expose staff personal data without RBAC permission checks |
| GDPR-038 | — | New | outlook-mail/oauth-config endpoint exposes OAuth configuration without authentication |
| GDPR-039 | — | New | Duplicate route definition for GET /api/v1/outlook-mail/connect — one unauthenticated, one authenticated |
| GDPR-040 | — | New | Uploads endpoint accepts files without RBAC permission checks — any authenticated user can upload to any folder |
| GDPR-041 | — | New | MSAL (@azure/msal-node) vulnerability — risk to Outlook/Microsoft Graph OAuth token handling |

---

## Public endpoint findings

| ID | Previous status | Current status | Notes |
|----|-----------------|-----------------|-------|
| PUB-001 | — | New | Shared JWT Secret Across Two Distinct Auth Planes (CRM users vs PA Portal clients) |
| PUB-002 | — | New | PA Portal Token Accepted by CRM authMiddleware (Cross-Plane Token Confusion) |
| PUB-003 | — | New | POST /api/v1/aml/authenticate — Unauthenticated AML Token Issuance |
| PUB-004 | — | New | Outlook Webhook Endpoints Fully Public (No Auth, No Signature Verification) |
| PUB-005 | — | New | Outlook Auth/Status and Permissions Endpoints Fully Public |
| PUB-006 | — | New | POST /api/v1/docusign/webhook Protected by CRM authMiddleware Instead of Webhook Signature Guard |
| PUB-007 | — | New | Dropdown Endpoints Fully Public — May Expose Internal Enumeration Data |
| PUB-008 | — | New | Order Form Prefill and Price Endpoints Fully Public — Potential Business-Logic Data Leakage |
| PUB-009 | — | New | POST /api/v1/order-form-requests/submit Fully Public — Unauthenticated Order Submission |
| PUB-010 | — | New | Duplicate Route Registration for GET /api/v1/outlook-mail/connect (One Public, One Protected) |
| PUB-011 | — | New | OAuth Callback and Config Endpoints Publicly Accessible |
| PUB-012 | — | New | Email Open Tracking Pixels Fully Public — Acceptable But Should Be Noted |
| PUB-013 | — | New | PATCH/POST /api/v1/outlook-mail/…/messages/:messageId/read Missing RBAC Permission Check |
| PUB-014 | — | New | POST /api/v1/orders/:order_id/services/:service_id/documents Missing RBAC Permission Check |
| PUB-015 | — | New | POST /api/v1/orders/:order_id/services/:service_id/readymade-company/confirm-sold Missing RBAC |
| PUB-016 | — | New | Document Template Create/List Routes Missing RBAC Permission Checks |
| PUB-017 | — | New | Readymade Company CRUD Routes Missing RBAC Permission Checks |
| PUB-018 | — | New | Shelf Director CRUD Routes Missing RBAC Permission Checks |
| PUB-019 | — | New | Commission /access and /me Routes Missing RBAC Scoping |
| PUB-020 | — | New | Activities, Dashboard, Departments, Services, Telephony, Xero, CRO Routes Missing RBAC |
| PUB-021 | — | New | Legacy 'admin' Role Bypasses All RBAC Checks |
| PUB-022 | — | New | AML Webhook Guard Uses String Equality (Timing-Attack Vulnerable) Secret Comparison |
| PUB-023 | — | New | set-password, reset-password, and refresh Token Types Signed with Same Secret as Access Tokens |
| PUB-024 | — | New | Hardcoded Credentials in Repository Files (Semgrep Findings) |
| PUB-025 | — | New | XSS in AML Route Handler — User Input Reflected in Response |
| PUB-026 | — | New | Dependency Vulnerabilities — High/Critical Severity npm Packages |
| PUB-027 | — | New | 'no-undef' — isValidId Used Without Import in thread.controller.js (Runtime Crash Risk) |
| PUB-028 | — | New | Constant Condition in email-campaign.service.js — Dead or Incorrect Logic Branch |
| PUB-029 | — | New | Empty catch/block Statements Silently Swallow Errors |

---

## Coding best practices findings

| ID | Previous status | Current status | Notes |
|----|-----------------|-----------------|-------|
| CODE-001 | — | New | src/modules/orders/order.service.js is 5557 lines (threshold: 1000) |
| CODE-002 | — | New | src/modules/order-form-requests/order-form-request.service.js is 5170 lines (threshold: 1000) |
| CODE-003 | — | New | src/modules/aml/aml-orchestration.service.js is 3917 lines (threshold: 1000) |
| CODE-004 | — | New | src/modules/tasks/task-automation.service.js is 2300 lines (threshold: 1000) |
| CODE-005 | — | New | src/modules/tasks/task.service.js is 2203 lines (threshold: 1000) |
| CODE-006 | — | New | src/modules/leads/lead.service.js is 2111 lines (threshold: 1000) |
| CODE-007 | — | New | src/modules/email-campaigns/email-campaign.service.js is 1621 lines (threshold: 1000) |
| CODE-008 | — | New | src/modules/order-form-requests/order-form-meta.normalize.js is 1488 lines (threshold: 1000) |
| CODE-009 | — | New | src/modules/orders/order.controller.js is 1425 lines (threshold: 1000) |
| CODE-010 | — | New | src/modules/order-form-requests/additional-one-off-aos.util.js is 1414 lines (threshold: 1000) |
| CODE-011 | — | New | src/modules/orders/voluntary-strike-off-order-review.service.js is 1195 lines (threshold: 1000) |
| CODE-012 | — | New | src/database/repositories/service-portfolio.repository.js is 1144 lines (threshold: 1000) |
| CODE-013 | — | New | src/integrations/outlook/outlook.service.js is 1127 lines (threshold: 1000) |
| CODE-014 | — | New | src/modules/email/outlook-mail.controller.js is 1066 lines (threshold: 1000) |
| CODE-015 | — | New | 'query' is assigned a value but never used. |
| CODE-016 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-017 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-017 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-017 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-017 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-017 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-017 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-018 | — | New | 'query' is assigned a value but never used. |
| CODE-018 | Open | Still Open | 'normalizeId' is assigned a value but never used. |
| CODE-019 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-019 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-020 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-020 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-021 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-021 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-022 | — | New | 'query' is assigned a value but never used. |
| CODE-023 | — | New | 'query' is assigned a value but never used. |
| CODE-024 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-024 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-025 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-025 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-026 | — | New | 'isValidId' is assigned a value but never used. |
| CODE-027 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-027 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-028 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-028 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-029 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-029 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-030 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-030 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-031 | — | New | 'query' is assigned a value but never used. |
| CODE-032 | — | New | 'query' is assigned a value but never used. |
| CODE-033 | — | New | 'query' is assigned a value but never used. |
| CODE-034 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-034 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-035 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-035 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-036 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-036 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-037 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-037 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-038 | — | New | 'pool' is assigned a value but never used. |
| CODE-039 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-039 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-040 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-040 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-041 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-041 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-042 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-042 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-043 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-043 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-044 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-044 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-045 | — | New | '_m' is assigned a value but never used. |
| CODE-045 | Open | Still Open | '_p' is assigned a value but never used. |
| CODE-046 | — | New | 'WINSTON_META_KEYS' is assigned a value but never used. |
| CODE-047 | — | New | 'logger' is assigned a value but never used. |
| CODE-048 | — | New | 'ctx' is assigned a value but never used. |
| CODE-049 | — | New | 'next' is defined but never used. Allowed unused args must match /^_/u. |
| CODE-050 | — | New | 'schema' is defined but never used. Allowed unused args must match /^_/u. |
| CODE-051 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-051 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-052 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'getClientQuestionnaireAssessmentConfig' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'buildFormationOnboardingPlainBody' is assigned a value but never used. |
| CODE-052 | Open | Still Open | 'directorPpsnAnswer' is defined but never used. |
| CODE-052 | Open | Still Open | 'directorIdNumberPresent' is defined but never used. |
| CODE-053 | — | New | Unnecessary escape character: \-. |
| CODE-054 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-054 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-054 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-054 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-054 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-055 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-055 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-056 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-056 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-057 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-057 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-058 | — | New | Unnecessary escape character: \[. |
| CODE-059 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-059 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-060 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-060 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-061 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-061 | Open | Still Open | 'isPaClientProfilePayloadShape' is assigned a value but never used. |
| CODE-062 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-062 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-063 | — | New | '_n' is assigned a value but never used. |
| CODE-063 | Open | Still Open | '_c' is assigned a value but never used. |
| CODE-064 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-064 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-065 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-065 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-066 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-066 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-067 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-067 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-068 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-068 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-069 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-069 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-069 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-069 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-069 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-069 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-070 | — | New | Unexpected constant condition. |
| CODE-071 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-072 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-072 | Open | Still Open | 'leadService' is assigned a value but never used. |
| CODE-073 | — | New | Empty block statement. |
| CODE-074 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-074 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-074 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-074 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-074 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-074 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-075 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-075 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-076 | — | New | 'size' is assigned a value but never used. |
| CODE-077 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-077 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-078 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-078 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-078 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-078 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-078 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-078 | Open | Still Open | 'options' is assigned a value but never used. |
| CODE-079 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-079 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-080 | — | New | 'emailParserService' is assigned a value but never used. |
| CODE-080 | Open | Still Open | 'DUPLICATE_ENQUIRY_HOURS' is assigned a value but never used. |
| CODE-081 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-081 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-082 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-082 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-083 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-083 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-084 | — | New | 'isMailScanningStandaloneShape' is assigned a value but never used. |
| CODE-084 | Open | Still Open | 'isUkOngoingStandaloneShape' is assigned a value but never used. |
| CODE-085 | — | New | 'DIRECTOR_KEYS' is assigned a value but never used. |
| CODE-085 | Open | Still Open | 'SHAREHOLDER_KEYS' is assigned a value but never used. |
| CODE-085 | Open | Still Open | 'BENEFICIAL_OWNER_KEYS' is assigned a value but never used. |
| CODE-086 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'amlOrchestration' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'resolveActiveStageTemplateForServiceKey' is defined but never used. |
| CODE-086 | Open | Still Open | 'amlIdentity' is assigned a value but never used. |
| CODE-086 | Open | Still Open | '_ignoreEmail' is assigned a value but never used. |
| CODE-086 | Open | Still Open | '_dropClientType' is assigned a value but never used. |
| CODE-086 | Open | Still Open | 'assignmentResolved' is assigned a value but never used. |
| CODE-087 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-087 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-088 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-088 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-089 | — | New | 'websiteBase' is defined but never used. |
| CODE-090 | — | New | 'logger' is assigned a value but never used. |
| CODE-091 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-091 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-092 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-092 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-093 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-093 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-094 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-094 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-095 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-095 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-095 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-095 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-095 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-095 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-096 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-096 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-096 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-096 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-096 | Open | Still Open | '_omitServices' is assigned a value but never used. |
| CODE-096 | Open | Still Open | 'serviceId' is defined but never used. Allowed unused args must match /^_/u. |
| CODE-097 | — | New | 'paClientDocumentRepo' is assigned a value but never used. |
| CODE-098 | — | New | 'paClientRepo' is assigned a value but never used. |
| CODE-099 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-099 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-100 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-100 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-101 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-101 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-102 | — | New | 'userId' is assigned a value but never used. |
| CODE-102 | Open | Still Open | 'userId' is assigned a value but never used. |
| CODE-103 | — | New | Unnecessary escape character: \_. |
| CODE-103 | Open | Still Open | Unnecessary escape character: \'. |
| CODE-104 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-104 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-105 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-105 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-106 | — | New | 'endStr' is assigned a value but never used. |
| CODE-107 | — | New | 'deleteFileFromSpaces' is assigned a value but never used. |
| CODE-107 | Open | Still Open | 'logger' is assigned a value but never used. |
| CODE-108 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-108 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-108 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-108 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-108 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-108 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-109 | — | New | Unnecessary escape character: \*. |
| CODE-109 | Open | Still Open | Unnecessary escape character: \-. |
| CODE-110 | — | New | Empty block statement. |
| CODE-111 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-111 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-112 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-112 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-112 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-112 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-113 | — | New | Unnecessary escape character: \". |
| CODE-113 | Open | Still Open | Unnecessary escape character: \". |
| CODE-114 | — | New | 'normalizeId' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'normalizeIds' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-114 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-115 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-115 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-116 | — | New | 'idKey' is assigned a value but never used. |
| CODE-116 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-117 | — | New | 'isValidId' is not defined. |
| CODE-118 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-119 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-119 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-120 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-120 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-121 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-121 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-122 | — | New | 'parseOptionalId' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-122 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-123 | — | New | Definition for rule 'import/no-dynamic-require' was not found. |
| CODE-124 | — | New | 'next' is defined but never used. Allowed unused args must match /^_/u. |
| CODE-125 | — | New | 'logger' is assigned a value but never used. |
| CODE-126 | — | New | 'normalizeIds' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'parseOptionalId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'parseRouteId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'requireId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'idKey' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'isValidId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'isPresentId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'sameId' is assigned a value but never used. |
| CODE-126 | Open | Still Open | 'advisoryLockKeyFromId' is assigned a value but never used. |
| CODE-127 | — | New | 'userRepository' is assigned a value but never used. |
| CODE-128 | — | New | @azure/msal-node: moderate severity vulnerability |
| CODE-129 | — | New | @babel/core: Arbitrary File Read via sourceMappingURL Comment |
| CODE-130 | — | New | @mapbox/node-pre-gyp: high severity vulnerability |
| CODE-131 | — | New | ajv has ReDoS when using `$data` option |
| CODE-132 | — | New | Basic FTP has Path Traversal Vulnerability in its downloadToDir() method |
| CODE-133 | — | New | body-parser: moderate severity vulnerability |
| CODE-134 | — | New | brace-expansion: Zero-step sequence causes process hang and memory exhaustion |
| CODE-135 | — | New | bullmq: moderate severity vulnerability |
| CODE-136 | — | New | engine.io: moderate severity vulnerability |
| CODE-137 | — | New | express: moderate severity vulnerability |
| CODE-138 | — | New | flatted vulnerable to unbounded recursion DoS in parse() revive phase |
| CODE-139 | — | New | follow-redirects leaks Custom Authentication Headers to Cross-Domain Redirect Targets |
| CODE-140 | — | New | form-data: CRLF injection in form-data via unescaped multipart field names and filenames |
| CODE-141 | — | New | ip-address has XSS in Address6 HTML-emitting methods |
| CODE-142 | — | New | JS-YAML: Quadratic-complexity DoS in merge key handling via repeated aliases |
| CODE-143 | — | New | lodash vulnerable to Code Injection via `_.template` imports key names |
| CODE-144 | — | New | minimatch has a ReDoS via repeated wildcards with non-matching literal in pattern |
| CODE-145 | — | New | Multer Vulnerable to Denial of Service via Uncontrolled Recursion |
| CODE-146 | — | New | node-cron: moderate severity vulnerability |
| CODE-147 | — | New | Nodemailer: Email to an unintended domain can occur due to Interpretation Conflict |
| CODE-148 | — | New | path-to-regexp vulnerable to Regular Expression Denial of Service via multiple route parameters |
| CODE-149 | — | New | Picomatch: Method Injection in POSIX Character Classes causes incorrect Glob Matching |
| CODE-150 | — | New | pm2 Regular Expression Denial of Service vulnerability |
| CODE-151 | — | New | qs has a remotely triggerable DoS: qs.stringify crashes with TypeError on null/undefined entries in comma-format arrays when encodeValuesOnly is set |
| CODE-152 | — | New | socket.io-adapter: moderate severity vulnerability |
| CODE-153 | — | New | socket.io allows an unbounded number of binary attachments |
| CODE-154 | — | New | Systeminformation vulnerable to Linux command injection in networkInterfaces() via unsanitized NetworkManager connection profile name |
| CODE-155 | — | New | node-tar Vulnerable to Arbitrary File Creation/Overwrite via Hardlink Path Traversal |
| CODE-156 | — | New | uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided |
| CODE-157 | — | New | ws: Uninitialized memory disclosure |
| CODE-158 | — | New | This application has API rate limiting controls. |
| CODE-159 | — | New | X-DNS-Prefetch-Control header is present and DNS Prefetch Control is enabled. More information: https://helmetjs.github.io/docs/dns-prefetch-control/ |
| CODE-160 | — | New | HSTS header is present. More information: https://helmetjs.github.io/docs/hsts/ |
| CODE-161 | — | New | X-Download-Options header is present. More information: https://helmetjs.github.io/docs/ienoopen/ |
| CODE-162 | — | New | Content-Type-Options header is present. More information: https://helmetjs.github.io/docs/dont-sniff-mimetype/ |
| CODE-163 | — | New | Default X-Powered-By is removed or modified. More information: https://helmetjs.github.io/docs/hide-powered-by/ |
| CODE-164 | — | New | X-XSS-Protection header is present. More information: https://helmetjs.github.io/docs/xss-filter/ |
| CODE-165 | — | New | A hardcoded password in plain text is identified. Store it properly in an environment variable. |
| CODE-166 | — | New | A hardcoded username in plain text is identified. Store it properly in an environment variable. |
| CODE-167 | — | New | A hardcoded username in plain text is identified. Store it properly in an environment variable. |
| CODE-167 | Open | Still Open | A hardcoded username in plain text is identified. Store it properly in an environment variable. |
| CODE-168 | — | New | A hardcoded password in plain text is identified. Store it properly in an environment variable. |
| CODE-169 | — | New | This application has API rate limiting controls. |
| CODE-170 | — | New | String comparisons using '===', '!==', '!=' and '==' is vulnerable to timing attacks. A timing attack allows the attacker to learn potentially sensitive information by, for example, measuring how long it takes for the application to respond to a request.  More info: https://nodejs.org/en/learn/getting-started/security-best-practices#information-exposure-through-timing-attacks-cwe-208 |
| CODE-171 | — | New | Untrusted User Input in Response will result in Reflected Cross Site Scripting Vulnerability. |
| CODE-172 | — | New | crypto.pseudoRandomBytes()/Math.random() is a cryptographically weak random number generator. |
| CODE-173 | — | New | This application has API rate limiting controls. |
| CODE-174 | — | New | Ensure that the regex used to compare with user supplied input is safe from regular expression denial of service. |
| CODE-175 | — | New | A hardcoded username in plain text is identified. Store it properly in an environment variable. |
| CODE-176 | — | New | Ensure that the regex used to compare with user supplied input is safe from regular expression denial of service. |
| CODE-177 | — | New | A hardcoded username in plain text is identified. Store it properly in an environment variable. |
| CODE-178 | — | New | A hardcoded password in plain text is identified. Store it properly in an environment variable. |
| CODE-179 | — | New | This application has API rate limiting controls. |

---

## v3 priority focus (new, worsened, or extended)

1. **GDPR-009** — No data subject rights API endpoints (erasure, access, portability, rectification) exist in the entire route inventory
2. **GDPR-015** — Hardcoded credentials/passwords detected in repository source files
3. **PUB-001** — Shared JWT Secret Across Two Distinct Auth Planes (CRM users vs PA Portal clients)
4. **PUB-002** — PA Portal Token Accepted by CRM authMiddleware (Cross-Plane Token Confusion)
5. **CODE-001** — src/modules/orders/order.service.js is 5557 lines (threshold: 1000)

