# Coding Best Practices — Technical Audit (v3)

**Audit date:** 2026-07-20  
**Commit:** `b9ed673a01449c8d91fc186be38de8da7a5a8030`  
**Branch:** `audit/v3`  
**Previous audit:** v2 `unknown` — see [CHANGELOG.md](./CHANGELOG.md)  

---

## God files (over threshold)

| File | Lines |
|------|-------|
| `src/modules/orders/order.service.js` | 5557 |
| `src/modules/order-form-requests/order-form-request.service.js` | 5170 |
| `src/modules/aml/aml-orchestration.service.js` | 3917 |
| `src/modules/tasks/task-automation.service.js` | 2300 |
| `src/modules/tasks/task.service.js` | 2203 |
| `src/modules/leads/lead.service.js` | 2111 |
| `src/modules/email-campaigns/email-campaign.service.js` | 1621 |
| `src/modules/order-form-requests/order-form-meta.normalize.js` | 1488 |
| `src/modules/orders/order.controller.js` | 1425 |
| `src/modules/order-form-requests/additional-one-off-aos.util.js` | 1414 |
| `src/modules/orders/voluntary-strike-off-order-review.service.js` | 1195 |
| `src/database/repositories/service-portfolio.repository.js` | 1144 |
| `src/integrations/outlook/outlook.service.js` | 1127 |
| `src/modules/email/outlook-mail.controller.js` | 1066 |

## Test inventory

| File | Type |
|------|------|
| `tests/integration/auth.login.test.js` | Integration |
| `tests/unit/auth/auth.service.test.js` | Unit |
| `tests/unit/auth/jwt.service.test.js` | Unit |
| `tests/unit/auth/password.service.test.js` | Unit |

---

## Findings

### CODE-001 — src/modules/orders/order.service.js is 5557 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/orders/order.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-002 — src/modules/order-form-requests/order-form-request.service.js is 5170 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-003 — src/modules/aml/aml-orchestration.service.js is 3917 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-004 — src/modules/tasks/task-automation.service.js is 2300 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task-automation.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-005 — src/modules/tasks/task.service.js is 2203 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-006 — src/modules/leads/lead.service.js is 2111 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/leads/lead.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-007 — src/modules/email-campaigns/email-campaign.service.js is 1621 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-008 — src/modules/order-form-requests/order-form-meta.normalize.js is 1488 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-meta.normalize.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-009 — src/modules/orders/order.controller.js is 1425 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-010 — src/modules/order-form-requests/additional-one-off-aos.util.js is 1414 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/additional-one-off-aos.util.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-011 — src/modules/orders/voluntary-strike-off-order-review.service.js is 1195 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/voluntary-strike-off-order-review.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-012 — src/database/repositories/service-portfolio.repository.js is 1144 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/service-portfolio.repository.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-013 — src/integrations/outlook/outlook.service.js is 1127 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/outlook/outlook.service.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-014 — src/modules/email/outlook-mail.controller.js is 1066 lines (threshold: 1000)

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-mail.controller.js:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-015 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/activity.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-016 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/aml-profile.repository.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-017 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-017 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-017 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-017 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-017 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-017 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/assignment-rule.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-018 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/client.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-018 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/client.repository.js:2 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-019 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-019 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/document-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-020 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-020 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/dropdown.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-021 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-021 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-campaign.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-022 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/email-template.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-023 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/enquiry.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-024 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-024 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-024 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-branch-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-025 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-025 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-business-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-026 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-compliance-reminder.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-027 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-027 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-027 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-express-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-028 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-028 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-readymade-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-029 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-029 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/formation-uk-data.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-030 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-030 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-031 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/incoming-email.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-032 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/lead.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-033 — 'query' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/notes.repository.js:6 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-034 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-034 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-034 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-034 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-034 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-034 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-034 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-035 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-035 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order-service-stage.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-036 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-036 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/order.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-037 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:4 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:5 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:6 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:7 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:9 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:10 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-037 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/recurring-service.repository.js:11 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-038 — 'pool' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/role.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-039 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-039 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-039 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-040 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-040 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/stage-action-generated-document.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-041 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-041 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-activities-client.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-042 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-042 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task-comment.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-043 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-043 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/task.repository.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-044 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:6 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:7 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:8 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:10 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:11 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-044 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:12 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-045 — '_m' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/docs/swagger/helpers.js:116 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-045 — '_p' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/docs/swagger/helpers.js:116 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-046 — 'WINSTON_META_KEYS' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/infrastructure/logger/log-sanitize.js:31 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-047 — 'logger' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/outlook/outlook.client.js:7 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-048 — 'ctx' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/logger/request-logger.middleware.js:13 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-049 — 'next' is defined but never used. Allowed unused args must match /^_/u.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/middleware/error.middleware.js:8 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-050 — 'schema' is defined but never used. Allowed unused args must match /^_/u.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/middleware/validation.middleware.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-051 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-051 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-051 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-onboarding-reminder.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-052 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:6 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:7 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:8 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:10 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'getClientQuestionnaireAssessmentConfig' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:45 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'buildFormationOnboardingPlainBody' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:66 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'directorPpsnAnswer' is defined but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:949 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-052 — 'directorIdNumberPresent' is defined but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:961 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-053 — Unnecessary escape character: \-.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/aml/aml-orchestration.service.js:3319 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-054 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-webhook.service.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-054 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-webhook.service.js:4 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-054 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-webhook.service.js:5 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-054 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-webhook.service.js:6 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-054 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-webhook.service.js:7 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-055 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-055 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/assignment-rules/assignment-rule.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-056 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-056 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-057 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-057 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/auth/auth.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-058 — Unnecessary escape character: \[.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/auth/auth.validation.js:43 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-059 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-059 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-059 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/calls/calls.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-060 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-060 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-061 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-061 — 'isPaClientProfilePayloadShape' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/client.service.js:21 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-062 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-062 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-activity.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-063 — '_n' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-officers.mapper.js:177 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-063 — '_c' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/clients/services/client-officers.mapper.js:177 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-064 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-064 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-065 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-065 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/document-generation/document-generation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-066 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-066 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-067 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-067 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/documents/client-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-068 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-068 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-069 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-069 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-069 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-069 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-069 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-069 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-070 — Unexpected constant condition.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:1222 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-071 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/attachment.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-072 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-072 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-072 — 'leadService' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email-assignment.service.js:13 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-073 — Empty block statement.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/email/email-assignment.service.js:53 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-074 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-074 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-074 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-074 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-074 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-074 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-075 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-075 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-entity-lookup.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-076 — 'size' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/outlook-mail.controller.js:360 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-077 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-077 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-077 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-078 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-078 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-078 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-078 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-078 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-078 — 'options' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.service.js:1318 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-079 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-079 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/lead.validation.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-080 — 'emailParserService' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/services/email-lead.service.js:18 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-080 — 'DUPLICATE_ENQUIRY_HOURS' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/leads/services/email-lead.service.js:50 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-081 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-081 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-082 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-082 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notes/notes.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-083 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-083 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-084 — 'isMailScanningStandaloneShape' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-meta.normalize.js:15 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-084 — 'isUkOngoingStandaloneShape' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-meta.normalize.js:18 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-085 — 'DIRECTOR_KEYS' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-party-array.util.js:7 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-085 — 'SHAREHOLDER_KEYS' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-party-array.util.js:8 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-085 — 'BENEFICIAL_OWNER_KEYS' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-party-array.util.js:9 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-086 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:4 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:5 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:10 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:12 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'amlOrchestration' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:50 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'resolveActiveStageTemplateForServiceKey' is defined but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:78 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'amlIdentity' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:783 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — '_ignoreEmail' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:4097 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — '_dropClientType' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:4097 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-086 — 'assignmentResolved' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form-requests/order-form-request.service.js:4113 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-087 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-087 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/order-form/order-form.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-088 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-088 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/constitution-merge-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-089 — 'websiteBase' is defined but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/formation-compliance-reminder-email.builder.js:13 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-090 — 'logger' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-aml-compliance.service.js:10 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-091 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-091 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-091 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-092 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-092 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-document.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-093 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-093 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-094 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-094 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order-service-stage-email.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-095 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-095 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-095 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-095 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-095 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-095 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-096 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-096 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:5 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-096 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:9 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-096 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:11 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-096 — '_omitServices' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:592 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-096 — 'serviceId' is defined but never used. Allowed unused args must match /^_/u.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/orders/order.service.js:2285 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-097 — 'paClientDocumentRepo' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/pa-clients/pa-client-document-review-task.service.js:17 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-098 — 'paClientRepo' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/pa-clients/pa-onboarding-profile.service.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-099 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-099 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-099 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-099 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-099 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-099 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-099 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/permissions/permission.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-100 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-100 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.controller.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-101 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-101 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/readymade-companies/readymade-company.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-102 — 'userId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/recurring-services/recurring-services.service.js:83 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-102 — 'userId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/recurring-services/recurring-services.service.js:115 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-103 — Unnecessary escape character: \_.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/service-portfolios/service-portfolios.service.js:126 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-103 — Unnecessary escape character: \'.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/service-portfolios/service-portfolios.service.js:126 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-104 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-104 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/department.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-105 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-105 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/settings/role.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-106 — 'endStr' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/services/task-reminder.service.js:66 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-107 — 'deleteFileFromSpaces' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-attachment.service.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-107 — 'logger' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-attachment.service.js:3 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-108 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-108 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-108 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-108 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-108 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-108 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-automation.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-109 — Unnecessary escape character: \*.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task-automation.service.js:96 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-109 — Unnecessary escape character: \-.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task-automation.service.js:96 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-110 — Empty block statement.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task-automation.service.js:1714 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-111 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-111 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-111 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task-comment.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-112 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-112 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-112 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-112 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/tasks/task.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-113 — Unnecessary escape character: \".

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task.service.js:2170 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-113 — Unnecessary escape character: \".

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/tasks/task.service.js:2170 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'normalizeId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-114 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-114 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-message.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-115 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-115 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/email-thread.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-116 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/thread-attachment.service.js:6 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-116 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/threads/services/thread-attachment.service.js:6 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-117 — 'isValidId' is not defined.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/threads/thread.controller.js:325 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-118 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/users/user-management.service.js:3 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-119 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-119 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-119 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/aml.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-120 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-120 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/email-campaign.queues.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-121 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-121 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/queues/order-form-unlinked.queue.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-122 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-122 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/rbac/rbac.service.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-123 — Definition for rule 'import/no-dynamic-require' was not found.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/rbac/rbac.service.js:40 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-124 — 'next' is defined but never used. Allowed unused args must match /^_/u.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/shared/utils/errorHandler.js:4 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-125 — 'logger' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/shared/utils/httpClient.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-126 — 'normalizeIds' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-126 — 'parseOptionalId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'parseRouteId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'requireId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'idKey' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'isValidId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'isPresentId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'sameId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-126 — 'advisoryLockKeyFromId' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/workers/aml.worker.js:1 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-127 — 'userRepository' is assigned a value but never used.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | tests/unit/auth/auth.service.test.js:28 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-128 — @azure/msal-node: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-129 — @babel/core: Arbitrary File Read via sourceMappingURL Comment

| Field | Value |
|-------|-------|
| **Severity** | Low |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-130 — @mapbox/node-pre-gyp: high severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-131 — ajv has ReDoS when using `$data` option

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-132 — Basic FTP has Path Traversal Vulnerability in its downloadToDir() method

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-133 — body-parser: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-134 — brace-expansion: Zero-step sequence causes process hang and memory exhaustion

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-135 — bullmq: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-136 — engine.io: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-137 — express: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-138 — flatted vulnerable to unbounded recursion DoS in parse() revive phase

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-139 — follow-redirects leaks Custom Authentication Headers to Cross-Domain Redirect Targets

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-140 — form-data: CRLF injection in form-data via unescaped multipart field names and filenames

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-141 — ip-address has XSS in Address6 HTML-emitting methods

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-142 — JS-YAML: Quadratic-complexity DoS in merge key handling via repeated aliases

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-143 — lodash vulnerable to Code Injection via `_.template` imports key names

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-144 — minimatch has a ReDoS via repeated wildcards with non-matching literal in pattern

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-145 — Multer Vulnerable to Denial of Service via Uncontrolled Recursion

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-146 — node-cron: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-147 — Nodemailer: Email to an unintended domain can occur due to Interpretation Conflict

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-148 — path-to-regexp vulnerable to Regular Expression Denial of Service via multiple route parameters

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-149 — Picomatch: Method Injection in POSIX Character Classes causes incorrect Glob Matching

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-150 — pm2 Regular Expression Denial of Service vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-151 — qs has a remotely triggerable DoS: qs.stringify crashes with TypeError on null/undefined entries in comma-format arrays when encodeValuesOnly is set

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-152 — socket.io-adapter: moderate severity vulnerability

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-153 — socket.io allows an unbounded number of binary attachments

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-154 — Systeminformation vulnerable to Linux command injection in networkInterfaces() via unsanitized NetworkManager connection profile name

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-155 — node-tar Vulnerable to Arbitrary File Creation/Overwrite via Hardlink Path Traversal

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-156 — uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-157 — ws: Uninitialized memory disclosure

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | package.json:0 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-158 — This application has API rate limiting controls.

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:7 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-159 — X-DNS-Prefetch-Control header is present and DNS Prefetch Control is enabled. More information: https://helmetjs.github.io/docs/dns-prefetch-control/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-160 — HSTS header is present. More information: https://helmetjs.github.io/docs/hsts/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-161 — X-Download-Options header is present. More information: https://helmetjs.github.io/docs/ienoopen/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-162 — Content-Type-Options header is present. More information: https://helmetjs.github.io/docs/dont-sniff-mimetype/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-163 — Default X-Powered-By is removed or modified. More information: https://helmetjs.github.io/docs/hide-powered-by/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-164 — X-XSS-Protection header is present. More information: https://helmetjs.github.io/docs/xss-filter/

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/app.js:23 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-165 — A hardcoded password in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/database/repositories/password-reset-otp.repository.js:5 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-166 — A hardcoded username in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/role.repository.js:6 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-167 — A hardcoded username in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:17 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-167 — A hardcoded username in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/database/repositories/user.repository.js:19 |
| **Recommendation** | — |
| **Status** | Still Open |
| **Related** | — |

### CODE-168 — A hardcoded password in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/database/repositories/user.repository.js:19 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-169 — This application has API rate limiting controls.

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/integrations/aml/aml.routes.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-170 — String comparisons using '===', '!==', '!=' and '==' is vulnerable to timing attacks. A timing attack allows the attacker to learn potentially sensitive information by, for example, measuring how long it takes for the application to respond to a request.  More info: https://nodejs.org/en/learn/getting-started/security-best-practices#information-exposure-through-timing-attacks-cwe-208

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/integrations/aml/aml.routes.js:31 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-171 — Untrusted User Input in Response will result in Reflected Cross Site Scripting Vulnerability.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/integrations/aml/aml.routes.js:199 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-172 — crypto.pseudoRandomBytes()/Math.random() is a cryptographically weak random number generator.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/aml/aml-api-retry.js:39 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-173 — This application has API rate limiting controls.

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/modules/auth/auth.routes.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-174 — Ensure that the regex used to compare with user supplied input is safe from regular expression denial of service.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email-campaigns/email-campaign.service.js:252 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-175 — A hardcoded username in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/email.socket.js:9 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-176 — Ensure that the regex used to compare with user supplied input is safe from regular expression denial of service.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/email/services/email-body-snapshot.service.js:147 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-177 — A hardcoded username in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | Medium |
| **Evidence** | src/modules/notifications/notification.socket.js:5 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-178 — A hardcoded password in plain text is identified. Store it properly in an environment variable.

| Field | Value |
|-------|-------|
| **Severity** | High |
| **Evidence** | src/modules/pa-portal/pa-portal-jwt.service.js:5 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

### CODE-179 — This application has API rate limiting controls.

| Field | Value |
|-------|-------|
| **Severity** | Informational |
| **Evidence** | src/modules/pa-portal/pa-portal.routes.js:2 |
| **Recommendation** | — |
| **Status** | New |
| **Related** | — |

