# GDPR / UK GDPR / Local DPA — Compliance Audit (v3)

**Audit date:** 2026-07-20  
**Commit:** `b9ed673a01449c8d91fc186be38de8da7a5a8030`  
**Branch:** `audit/v3`  
**Previous audit:** v2 `unknown` — see [CHANGELOG.md](./CHANGELOG.md)  

---

## Findings

### GDPR-001 — Multiple unauthenticated endpoints expose internal state or trigger sensitive operations

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/outlook/outlook.routes.js:16; src/integrations/outlook/outlook.routes.js:17; src/integrations/outlook/outlook.routes.js:18; src/integrations/outlook/outlook.routes.js:21; src/integrations/outlook/outlook.routes.js:29; src/modules/email/outlook.routes.js:28; src/modules/email/outlook.routes.js:36; src/modules/email/outlook.routes.js:37; src/modules/order-form/order-form.routes.js:14; src/modules/order-form/order-form.routes.js:16; src/modules/order-form-requests/order-form-request.routes.js:7; src/modules/dropdowns/dropdown.routes.js:6; src/modules/dropdowns/dropdown.routes.js:7; src/modules/dropdowns/dropdown.routes.js:8 |
| **Recommendation** | Apply authMiddleware to all routes that return internal data or accept submissions containing personal data. Specifically: (1) POST /api/v1/order-form-requests/submit accepts a full order form submission with personal data and has no authentication or CSRF protection; (2) GET /api/v1/order-forms/prefill and /price can pre-fill personal data without auth; (3) all Outlook webhook/health/auth-status/permissions routes expose integration state without authentication; (4) GET /api/v1/outlook-mail/callback and /oauth-config expose OAuth configuration unauthenticated. At minimum, the order-form-requests/submit endpoint needs rate-limiting and bot protection if intentionally public. |
| **Status** | New |
| **Related** | — |

### GDPR-002 — AML authenticate endpoint is completely unauthenticated with no middleware

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js:38 |
| **Recommendation** | POST /api/v1/aml/authenticate has an empty middleware stack, meaning any caller can invoke AML authentication flows (which process special-category identity verification data) without presenting credentials. Add at minimum authMiddleware and requirePermission(AML_RBAC_SECTIONS, RBAC_ACTIONS.CREATE). If this endpoint must be called by an external system, implement HMAC or mutual TLS authentication rather than leaving it open. |
| **Status** | New |
| **Related** | — |

### GDPR-003 — DocuSign webhook accepts personal data from internet with only authMiddleware (no webhook signature validation)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/docusign/docusign.routes.js:7 |
| **Recommendation** | POST /api/v1/docusign/webhook is protected only by authMiddleware (a Bearer JWT check), which is inappropriate for a webhook receiver — DocuSign will not supply a JWT. This means either (a) the endpoint is effectively unauthenticated in practice (JWT check will always fail for DocuSign calls), or (b) the webhook payload (which contains signing-party PII) is only reachable if someone supplies a valid internal token, making it an SSRF risk. Implement DocuSign's HMAC webhook signature verification (X-DocuSign-Signature-* headers) instead and remove authMiddleware from this route. |
| **Status** | New |
| **Related** | — |

### GDPR-004 — Email open-tracking pixel endpoints log recipient behaviour without consent mechanism

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/email-campaigns/email-campaigns.routes.js:11; src/modules/email-campaigns/email-campaigns.routes.js:12 |
| **Recommendation** | GET /api/v1/email-campaigns/track/open/:token.gif and /track/open/:token are unauthenticated pixel-tracking endpoints. Under GDPR/ePrivacy, tracking email opens constitutes processing behavioural data about identifiable individuals (leads/clients). This requires: (1) a documented lawful basis (likely legitimate interest with a balancing test, or explicit consent); (2) disclosure in a privacy notice; (3) a means for data subjects to opt out. Verify that the token does not encode personal data directly in the URL. If open-tracking records are stored indefinitely, apply the same retention schedule as other marketing data. Consider whether Mailchimp (which also tracks opens) duplicates this tracking, creating two uncoordinated records of the same behaviour. |
| **Status** | New |
| **Related** | — |

### GDPR-005 — Mailchimp integration transfers personal data to a third-party processor without documented GDPR safeguards visible in code

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/mailchimp/mailchimp.routes.js:12; src/integrations/mailchimp/mailchimp.routes.js:17; src/integrations/mailchimp/mailchimp.routes.js:32; src/integrations/mailchimp/mailchimp.routes.js:38 |
| **Recommendation** | Mailchimp (a US-based processor) receives personal data (email addresses, names, campaign membership) via POST /api/v1/mailchimp/broadcast and campaign creation. Ensure: (1) a Data Processing Agreement (DPA) is in place with Mailchimp; (2) transfer to the US is covered by an SCCs/adequacy decision and documented; (3) the categories of data sent are listed in a ROPA; (4) the lawful basis for marketing communications is recorded and individuals can exercise opt-out rights that propagate back to both Mailchimp and the local database. The broadcast endpoint must check suppression/do-not-contact flags before sending. |
| **Status** | New |
| **Related** | — |

### GDPR-006 — Xero integration transfers financial personal data cross-border without documented safeguards

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/xero/xero.routes.js:5; src/integrations/xero/xero.routes.js:6; src/integrations/xero/xero.routes.js:7 |
| **Recommendation** | Xero (NZ/AU/UK hosted, but data may be routed internationally) receives invoice and financial personal data. Confirm: (1) a DPA is executed; (2) any cross-border transfer is covered by an appropriate Article 46 safeguard or adequacy decision; (3) data minimisation is applied — only send fields required for invoicing. The /sync endpoint should be audited to confirm it does not push raw PII fields beyond what Xero requires. |
| **Status** | New |
| **Related** | — |

### GDPR-007 — CRO director lookup transfers personal data to an external registry without data minimisation controls

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/cro/cro.routes.js:7 |
| **Recommendation** | GET /api/v1/cro/director/:id fetches director information from the Companies Registration Office API. Director data (name, address, date of birth, PPS number in some cases) is special or highly sensitive personal data. Ensure: (1) only the minimum fields needed for AML/KYC purposes are stored locally; (2) cached responses are subject to the same retention schedule as AML data; (3) access is logged for audit trail purposes (currently only authMiddleware is present, with no RBAC permission check — add requirePermission). |
| **Status** | New |
| **Related** | — |

### GDPR-008 — AML IDV session data and identity verification certificates are special-category data — no erasure or portability API exists

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js:158; src/integrations/aml/aml.routes.js:169; src/integrations/aml/aml.routes.js:191; src/integrations/aml/aml.routes.js:206 |
| **Recommendation** | AML identity verification sessions store biometric/identity document data which constitutes special-category data under Article 9 GDPR. There is no DELETE endpoint for IDV sessions or AML client records anywhere in the route inventory. This violates Article 17 (right to erasure) and Article 20 (right to portability) obligations. Additionally, there is no documented retention schedule for AML records — note that AML/CDD obligations under the Money Laundering Regulations 2017 mandate retention for at least 5 years post-relationship end, but data must be deleted at the end of that period. Implement: (1) a documented retention schedule; (2) a scheduled purge job; (3) a data subject erasure handler that either deletes or pseudonymises AML records once the mandatory retention period expires. |
| **Status** | New |
| **Related** | — |

### GDPR-009 — No data subject rights API endpoints (erasure, access, portability, rectification) exist in the entire route inventory

| Field | Value |
|-------|-------|
| **Severity** | Critical |
| **Evidence** | src/modules/clients/client.routes.js (line-range: 16-139); src/modules/leads/leads.routes.js (line-range: 19-127); src/modules/pa-portal/pa-portal.routes.js (line-range: 28-135) |
| **Recommendation** | The entire route inventory contains no dedicated endpoints for: (1) Subject Access Requests (Article 15) — no endpoint returns a portable data export for a data subject; (2) Right to erasure (Article 17) — DELETE endpoints for clients and leads do not appear; contact DELETE exists but does not cascade; (3) Right to portability (Article 20) — no machine-readable export; (4) Right to object (Article 21) — no opt-out endpoint beyond the do-not-contact flag on leads; (5) Right to rectification (Article 16) — edits exist but are staff-facing, not self-service. Implement a dedicated DSR (Data Subject Request) workflow with: a submission endpoint, an identity verification step, a 30-day SLA tracker, and automated data export/deletion covering all tables (leads, clients, contacts, AML profiles, call records, tasks, notes, email threads, documents). |
| **Status** | New |
| **Related** | — |

### GDPR-010 — No data retention / purge schedule is implemented — personal data kept indefinitely

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/leads/leads.routes.js (line-range: 19-127); src/modules/clients/client.routes.js (line-range: 16-139); src/modules/calls/calls.routes.js:42; src/modules/email-campaigns/email-campaigns.routes.js (line-range: 11-62) |
| **Recommendation** | No cron job, background worker, or scheduled task for data retention/purge is visible in the route inventory or static findings. Personal data for leads, clients, call recordings, email threads, task comments, and campaign tracking must be subject to documented retention periods. Implement: (1) a retention policy document specifying periods for each data category; (2) an automated purge job (e.g. via the existing BullMQ/node-cron infrastructure) that anonymises or deletes records after their retention period; (3) soft-delete with scheduled hard-delete for GDPR compliance; (4) specifically for AML records, enforce the mandatory 5-year post-relationship retention and then delete. |
| **Status** | New |
| **Related** | — |

### GDPR-011 — Telephony integration stores call records containing personal data without visible retention controls or data minimisation

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/telephony/telephony.routes.js:5; src/integrations/telephony/telephony.routes.js:6; src/integrations/telephony/telephony.routes.js:7; src/modules/calls/calls.routes.js:27; src/modules/calls/calls.routes.js:31 |
| **Recommendation** | Call records (which may include call recordings and metadata about communications with data subjects) are collected via the 3CX webhook and the telephony integration. Under GDPR, call recordings are personal data and may be sensitive depending on content. Ensure: (1) callers are informed of recording (transparency); (2) the lawful basis is documented; (3) recordings are retained only for the minimum necessary period and then deleted; (4) the 3CX webhook guard (callsWebhookGuard) implements HMAC or IP-allowlist verification — confirm the guard is sufficient. The telephony initiate endpoint (POST /api/v1/telephony/calls/initiate) should be subject to RBAC permission checks, not just authMiddleware. |
| **Status** | New |
| **Related** | — |

### GDPR-012 — Order form submission endpoint accepts PII without authentication, rate-limiting, or CSRF protection

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/order-form-requests/order-form-request.routes.js:7 |
| **Recommendation** | POST /api/v1/order-form-requests/submit has no middleware at all. This endpoint presumably accepts a full order form containing personal data (name, address, company details, director information, possibly AML data). Without authentication or rate-limiting: (1) it can be abused to inject arbitrary personal data records; (2) it cannot be tied to a verified identity for audit purposes; (3) it is vulnerable to enumeration and spam. Add at minimum: a CAPTCHA or token-based submission guard, rate limiting, input validation, and logging of submission origin (IP address, timestamp) for audit. If submissions are linked to a specific lead/client by a pre-shared token, validate and expire that token on use. |
| **Status** | New |
| **Related** | — |

### GDPR-013 — accessToken URL parameter in assessment routes exposes sensitive token in server logs and browser history

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js:249; src/integrations/aml/aml.routes.js:259 |
| **Recommendation** | GET /api/v1/aml/assessments/:id/:accessToken/questions and GET /api/v1/aml/assessments/:id/:accessToken embed an access token directly in the URL path. This causes the token to appear in: server access logs (potentially containing PII-linked session tokens), browser history, HTTP Referer headers, and proxy/CDN logs. Move the accessToken to an Authorization header or a short-lived cookie. If the token encodes or provides access to a specific data subject's AML assessment, this is also a pseudonym for that person and must be treated as personal data in logging. |
| **Status** | New |
| **Related** | — |

### GDPR-014 — PA Portal JWT shares the same secret as the main application JWT — token confusion risk

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/pa-portal/pa-portal-jwt.service.js:8; src/modules/pa-portal/pa-portal-jwt.service.js:23; src/modules/auth/jwt.service.js:9 |
| **Recommendation** | Both signPaPortalAccessToken() and signAccessToken() use jwtConfig.accessToken.secret (the same JWT_SECRET). Although the token type claim (type: 'pa_portal' vs no type) provides some differentiation, a CRM user JWT could potentially be accepted by verifyPaPortalAccessToken() if type checking is bypassed or misconfigured, and vice versa. Additionally, paPortalAuthMiddleware does not check the token type before calling jwtService.verifyPaPortalAccessToken — if an attacker presents a valid CRM JWT to a PA portal endpoint, the verify function will attempt verification with the same secret. Use a separate secret (PA_PORTAL_JWT_SECRET) for PA portal tokens to enforce cryptographic isolation between the two user populations. |
| **Status** | New |
| **Related** | — |

### GDPR-015 — Hardcoded credentials/passwords detected in repository source files

| Field | Value |
|-------|-------|
| **Severity** | Critical |
| **Evidence** | src/database/repositories/password-reset-otp.repository.js:5; src/database/repositories/user.repository.js:19; src/database/repositories/role.repository.js:6; src/database/repositories/user.repository.js:17; src/modules/email/email.socket.js:9; src/modules/notifications/notification.socket.js:5; src/modules/pa-portal/pa-portal-jwt.service.js:5 |
| **Recommendation** | Semgrep detected hardcoded passwords and usernames in multiple production source files. These values are committed to the repository and are therefore visible to anyone with repository access, in CI logs, and in any deployment artefact. Under GDPR Article 32, appropriate technical measures must be applied to protect personal data — hardcoded credentials directly undermine database and service security. Immediate actions: (1) rotate all affected credentials immediately; (2) move all secrets to environment variables or a secrets manager (HashiCorp Vault, AWS Secrets Manager, etc.); (3) add a pre-commit hook (e.g. git-secrets, truffleHog) to prevent future credential commits; (4) audit git history to confirm the extent of exposure and determine if a personal data breach notification is required under Article 33. |
| **Status** | New |
| **Related** | — |

### GDPR-016 — Document upload endpoints lack RBAC permission checks on order service document creation

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.routes.js:92; src/modules/orders/order.routes.js:304 |
| **Recommendation** | POST /api/v1/orders/:order_id/services/:service_id/documents has only authMiddleware and upload.fields — the requirePermission check that appears on analogous GET and other POST document routes is absent. This means any authenticated user can upload documents to any order service without needing ORDERS.CREATE permission. Add requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE) before the upload middleware on both routes. Also confirm that the upload middleware itself enforces file-type restrictions to prevent malicious file uploads. |
| **Status** | New |
| **Related** | — |

### GDPR-017 — Outlook Graph webhook endpoints have no authentication — arbitrary callers can inject email events

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/outlook/outlook.routes.js:16; src/integrations/outlook/outlook.routes.js:17 |
| **Recommendation** | POST and GET /api/v1/outlook/webhooks/graph have no middleware. Microsoft Graph webhook validation (subscription validation uses a GET with a validationToken query parameter) requires no auth, but subsequent notification POSTs should be validated using Microsoft's clientState secret and/or the notification's encryptedContent. Without validation, any party can forge webhook events and inject email metadata into the system, potentially creating fraudulent client activity records. Implement Microsoft Graph webhook signature validation using the clientState value stored at subscription time. |
| **Status** | New |
| **Related** | — |

### GDPR-018 — Email campaign tracking stores behavioural data (open events) — no consent mechanism or suppression list integration visible

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/email-campaigns/email-campaigns.routes.js:11; src/modules/email-campaigns/email-campaigns.routes.js:12; src/modules/email-campaigns/email-campaigns.routes.js:46; src/modules/email-campaigns/email-campaigns.routes.js:49 |
| **Recommendation** | The email campaign module tracks email opens (pixel tracking) and provides retry-failed and send-test endpoints. Under GDPR and the ePrivacy Directive (as applied in Ireland/UK), tracking individual email open behaviour requires either: (a) legitimate interest with a documented balancing test, or (b) consent. The system must: (1) honour opt-out/do-not-contact flags before sending campaigns (verify the /do-not-contact route flag propagates to campaign sends); (2) expose a suppression/unsubscribe mechanism to recipients; (3) document the lawful basis for marketing in a privacy notice; (4) apply data minimisation to open-tracking records (store aggregate statistics rather than per-individual open timestamps where possible). |
| **Status** | New |
| **Related** | — |

### GDPR-019 — auth.middleware.js leaks development hints in non-production environments via JSON error response

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/middleware/auth.middleware.js:21 |
| **Recommendation** | The authMiddleware returns a hint field in the JSON error response when NODE_ENV !== 'production', referencing an internal dev token endpoint. While gated on environment, this pattern is fragile — if NODE_ENV is misconfigured in staging/pre-production environments that face the internet, internal endpoint paths are disclosed. Replace with a static error message and document the dev token endpoint in internal developer documentation only. |
| **Status** | New |
| **Related** | — |

### GDPR-020 — RBAC admin bypass: JWT role 'admin' completely bypasses all permission checks

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/rbac/rbac.middleware.js:28 |
| **Recommendation** | The requirePermission middleware contains a hard-coded bypass: if legacyRole === 'admin', all permission checks are skipped. This means any token with role: 'admin' in the JWT payload has unrestricted access to all personal data across all modules. Under GDPR Article 5(1)(f) (integrity and confidentiality) and Article 25 (data protection by design), even privileged users should be subject to access controls and audit logging. Actions: (1) remove the blanket admin bypass and instead create an explicit 'super-admin' role in the RBAC matrix with all permissions granted; (2) ensure all admin actions are logged in the observability module; (3) apply the principle of least privilege — admin users should not automatically have access to, e.g., AML special-category data unless explicitly granted. |
| **Status** | New |
| **Related** | — |

### GDPR-021 — No Privacy Notice / consent capture mechanism visible in any route

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/order-form-requests/order-form-request.routes.js:7; src/modules/leads/leads.routes.js:31; src/modules/clients/client.routes.js:16 |
| **Recommendation** | No route in the inventory serves or records acceptance of a privacy notice, cookie consent, or marketing consent. Under GDPR Articles 13/14, data subjects must be informed at the point of data collection. Under Article 7, where consent is the lawful basis, it must be freely given, specific, informed, and unambiguous, with a record kept. Implement: (1) a consent record table and API endpoint that records timestamp, version of privacy notice accepted, and the channel/context of collection; (2) a privacy notice served to new clients/leads at onboarding; (3) a consent withdrawal endpoint; (4) pre-population of consent status in order forms and AML onboarding flows. |
| **Status** | New |
| **Related** | — |

### GDPR-022 — Semgrep XSS finding: unvalidated user input reflected in AML certificate response

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js:199 |
| **Recommendation** | Semgrep flagged an Express XSS vulnerability at line 199 of aml.routes.js, near the GET /api/v1/aml/idvsessions/:id/certificate endpoint. IDV certificate data retrieved from the AML provider should not be reflected directly into responses without sanitisation. Since this endpoint serves identity verification certificates containing personal data (name, DOB, document numbers), an XSS here could allow exfiltration of special-category data. Sanitise any user-supplied or AML-provider-returned HTML content before writing it to the response. Use a content-type of application/pdf or application/json rather than text/html where possible. |
| **Status** | New |
| **Related** | — |

### GDPR-023 — Timing attack vulnerability in AML webhook signature comparison

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/aml/aml.routes.js:31 |
| **Recommendation** | Semgrep flagged a timing attack risk at line 31 of aml.routes.js, likely in the amlWebhookGuard where a shared secret or HMAC is compared using === rather than a constant-time comparison. Replace with crypto.timingSafeEqual() for all HMAC/secret comparisons in webhook guards. This is particularly important for the AML webhook, which receives notifications about identity verification results for real individuals. |
| **Status** | New |
| **Related** | — |

### GDPR-024 — follow-redirects leaks authentication headers to cross-domain redirects — risk of credential/PII exfiltration

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | npm audit finding 1116560: follow-redirects leaks custom authentication headers (including Authorization tokens containing user identity) when following cross-domain redirects. This package is likely used by axios or node-fetch which are used in the Mailchimp, Xero, AML, CRO, DocuSign, Outlook, and telephony integrations — all of which process personal data. Upgrade follow-redirects to a patched version immediately. Until upgraded, explicitly set maxRedirects: 0 on any HTTP client that sends Authorization headers to external services. |
| **Status** | New |
| **Related** | — |

### GDPR-025 — Nodemailer vulnerability: email sent to unintended domain — risk of PII disclosure

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | npm audit finding 1109804: Nodemailer can send emails to unintended domains due to an interpretation conflict. This is particularly severe in this application because Nodemailer is used to send AML onboarding emails, password reset OTPs, and client communications containing personal data. A misconfigured or manipulated email address could result in personal data being sent to the wrong recipient — a personal data breach under Article 4(12) GDPR requiring potential notification under Article 33. Upgrade Nodemailer to the patched version immediately and add email address validation (domain allowlisting) before any send operation. |
| **Status** | New |
| **Related** | — |

### GDPR-026 — form-data CRLF injection — risk of manipulated multipart payloads containing personal data

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | npm audit finding 1120743: form-data allows CRLF injection via unescaped multipart field names and filenames. This affects any multipart upload in the application (client documents, order documents, task attachments, PA portal document uploads). An attacker could inject headers into multipart requests forwarded to third-party processors (DocuSign, AML provider, Xero). Upgrade form-data to the patched version. |
| **Status** | New |
| **Related** | — |

### GDPR-027 — Multer DoS via uncontrolled recursion — risk of availability impact on document upload endpoints

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | npm audit finding 1113996: Multer is vulnerable to denial of service via uncontrolled recursion. Multiple routes accept multipart file uploads (client documents, order documents, task attachments, PA portal uploads). A DoS on these endpoints would prevent clients and staff from uploading required AML/KYC documents, impacting data subject rights fulfilment. Upgrade Multer to the patched version. |
| **Status** | New |
| **Related** | — |

### GDPR-028 — PA Portal lacks data deletion capability for PA client personal data

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/pa-portal/pa-portal.routes.js:28; src/modules/pa-portal/pa-portal.routes.js:104; src/modules/pa-portal/pa-portal.routes.js:110; src/modules/pa-portal/pa-portal.routes.js:113 |
| **Recommendation** | The PA portal exposes endpoints for creating, reading, and updating contacts, notes, documents, and orders for PA clients. While DELETE exists for contacts (line 113) and individual notifications (line 132), there is no endpoint for a PA client to request deletion of their own account/profile or for an administrator to purge a PA client's personal data. PA clients are data subjects in their own right. Implement: (1) a PA client account deletion endpoint; (2) cascade deletion or anonymisation of associated contacts, notes, documents, and order history; (3) a mechanism for PA clients to export their own data (portability). |
| **Status** | New |
| **Related** | — |

### GDPR-029 — Observability / request-trace endpoints may expose personal data in stored request logs

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/observability/observability.routes.js:16; src/modules/observability/observability.routes.js:22; src/modules/observability/observability.routes.js:28 |
| **Recommendation** | GET /api/v1/observability/request-traces and /request-traces/:requestId expose stored HTTP request traces to users with SYSTEM_LOGS.VIEW permission. If request bodies are logged (which is common in observability systems), these traces may contain personal data (form fields, email addresses, names, AML responses). Ensure: (1) request bodies are redacted/sanitised before storage in the observability store — PII fields (email, name, dob, passport numbers) must not appear in traces; (2) the log sanitisation module (src/infrastructure/logger/log-sanitize.js) is applied to all stored traces; (3) access to observability data is audited; (4) observability records are subject to a short retention period (30-90 days recommended). |
| **Status** | New |
| **Related** | — |

### GDPR-030 — Auth events stored in observability module — personal data (email/userId) in audit log without defined retention

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/observability/observability.routes.js:28 |
| **Recommendation** | GET /api/v1/observability/auth-events exposes authentication event logs. Auth events necessarily contain personal data (user identifiers, email addresses, IP addresses, timestamps). Ensure: (1) a documented retention period for auth logs (typically 12 months for security purposes, then deletion); (2) IP addresses are treated as personal data and subject to the same controls; (3) auth event logs are not accessible to non-security-admin roles; (4) the logs are stored encrypted at rest. |
| **Status** | New |
| **Related** | — |

### GDPR-031 — Readymade companies and shelf directors store personal data (director names/DOB) without RBAC permission controls

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.routes.js:8; src/modules/readymade-companies/readymade-company.routes.js:9; src/modules/shelf-directors/shelf-director.routes.js:8; src/modules/shelf-directors/shelf-director.routes.js:9 |
| **Recommendation** | All readymade-companies and shelf-directors endpoints are protected only by authMiddleware with no requirePermission check. These records contain personal data about real individuals (director names, dates of birth, PPS numbers for CRO filings). Any authenticated user regardless of role can create, list, update, or delete these records. Add appropriate RBAC permission checks (e.g. requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.*)) to all endpoints in these modules. |
| **Status** | New |
| **Related** | — |

### GDPR-032 — Document templates and generated documents endpoints lack fine-grained RBAC

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-templates.routes.js:8; src/modules/document-generation/document-templates.routes.js:9 |
| **Recommendation** | POST /api/v1/templates/create and GET /api/v1/templates/list are protected only by authMiddleware. Document templates may embed personal data fields or PII-containing placeholders. Any authenticated user can create or list templates. Add requirePermission checks aligned to the GENERATED_DOCS_RBAC_SECTIONS used on the generated-documents routes. |
| **Status** | New |
| **Related** | — |

### GDPR-033 — Weak random number generator used in AML retry logic

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-api-retry.js:39 |
| **Recommendation** | Semgrep flagged use of Math.random() (a cryptographically weak PRNG) in the AML API retry module. While jitter/backoff calculation is a common use case for Math.random(), if the random value is used for any purpose that affects security decisions (e.g. generating retry tokens, nonces, or session identifiers for AML calls), it must be replaced with crypto.randomInt() or crypto.randomBytes(). Review the context at line 39 to confirm the scope of use. |
| **Status** | New |
| **Related** | — |

### GDPR-034 — Commission endpoints expose staff salary/commission personal data without fine-grained access controls

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/commission/commission.routes.js:13; src/modules/commission/commission.routes.js:16 |
| **Recommendation** | GET /api/v1/commission/access and GET /api/v1/commission/me are protected only by authMiddleware with no requirePermission check. Commission data constitutes personal financial data about employees/contractors (salespersons). Under GDPR, financial data about identifiable individuals requires appropriate access controls. Ensure: (1) /commission/me returns only the authenticated user's own commission data (verify the handler enforces this and does not allow IDOR via query parameters); (2) /commission/access is reviewed — if it returns a list of users' commission access levels, it requires RBAC protection; (3) consider whether employee commission data requires a separate lawful basis under employment law. |
| **Status** | New |
| **Related** | — |

### GDPR-035 — Activities endpoint returns cross-entity personal data without RBAC permission check

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/activities/activities.routes.js:5 |
| **Recommendation** | GET /api/v1/activities/ is protected only by authMiddleware. The activities module aggregates actions across clients, leads, and orders — this is a high-value data aggregation endpoint that may expose personal data about multiple data subjects. Add requirePermission checks appropriate to the data returned. Confirm the handler applies data scoping to restrict results to entities the authenticated user is authorised to view. |
| **Status** | New |
| **Related** | — |

### GDPR-036 — Dashboard endpoint returns aggregated personal data without RBAC permission check

| Field | Value |
|-------|-------|
| **Severity** | Low |
| **Evidence** | src/modules/dashboard/dashboard.routes.js:5 |
| **Recommendation** | GET /api/v1/dashboard/ is protected only by authMiddleware. Dashboard data typically includes aggregated statistics that may be derived from personal data. While lower risk than raw PII endpoints, ensure the dashboard handler applies role-appropriate data scoping so a junior user does not see organisation-wide personal data summaries they are not entitled to view. |
| **Status** | New |
| **Related** | — |

### GDPR-037 — Departments and agents endpoints expose staff personal data without RBAC permission checks

| Field | Value |
|-------|-------|
| **Severity** | Low |
| **Evidence** | src/modules/departments/departments.routes.js:13; src/modules/departments/departments.routes.js:14; src/modules/departments/departments.routes.js:15 |
| **Recommendation** | GET /api/v1/departments/list, /agents, and /:department_id/agents are protected only by authMiddleware. Agent listings expose staff personal data (names, email addresses, department membership). Add requirePermission checks. The /agents endpoint in particular (which appears to return all agents across all departments) should be restricted to users who legitimately need cross-department visibility. |
| **Status** | New |
| **Related** | — |

### GDPR-038 — outlook-mail/oauth-config endpoint exposes OAuth configuration without authentication

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook.routes.js:37 |
| **Recommendation** | GET /api/v1/outlook-mail/oauth-config returns OAuth configuration (likely including client_id, redirect_uri, and scopes) to any unauthenticated caller. While client IDs are not secret, exposing full OAuth configuration publicly can assist attackers in crafting OAuth phishing flows targeting your users. Add at minimum authMiddleware to this endpoint. Additionally verify this endpoint does not return any client secrets. |
| **Status** | New |
| **Related** | — |

### GDPR-039 — Duplicate route definition for GET /api/v1/outlook-mail/connect — one unauthenticated, one authenticated

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook.routes.js:28; src/modules/email/outlook.routes.js:30 |
| **Recommendation** | There are two route definitions for GET /api/v1/outlook-mail/connect at lines 28 and 30 — the first has no middleware (unauthenticated), the second has authMiddleware and requirePermission. In Express, whichever is registered first will match. If the unauthenticated definition (line 28) is registered first, the authenticated version at line 30 is unreachable and the endpoint is effectively public. Remove the duplicate, ensure only the authenticated version is active, and add a test to prevent regression. |
| **Status** | New |
| **Related** | — |

### GDPR-040 — Uploads endpoint accepts files without RBAC permission checks — any authenticated user can upload to any folder

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/uploads/uploads.routes.js:17; src/modules/uploads/uploads.routes.js:28 |
| **Recommendation** | GET /api/v1/uploads/:folder and POST /api/v1/uploads/:folder are protected only by authMiddleware. The :folder parameter is user-controlled, meaning any authenticated user can upload files to arbitrary storage folders. This could allow: (1) uploading malicious files to folders used by other users; (2) reading files from folders the user should not access. Add RBAC permission checks and validate the :folder parameter against an allowlist of permitted folder names. |
| **Status** | New |
| **Related** | — |

### GDPR-041 — MSAL (@azure/msal-node) vulnerability — risk to Outlook/Microsoft Graph OAuth token handling

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | npm audit reports a moderate severity vulnerability in @azure/msal-node, which is used for Microsoft Graph/Outlook OAuth authentication. OAuth tokens acquired via MSAL are used to access user email data (personal data). Upgrade @azure/msal-node to the patched version. Verify the nature of the vulnerability (token disclosure, token validation bypass, etc.) and assess whether any access tokens may have been compromised. |
| **Status** | New |
| **Related** | — |

