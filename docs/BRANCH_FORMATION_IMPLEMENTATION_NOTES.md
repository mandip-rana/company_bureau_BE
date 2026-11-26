# Branch formation — implementation notes (API & portal)

This document summarises what changed for **Branch Formation** versus the previous **Company-only** behaviour, so you can align the portal, CRM, and integrations.

## Database

- Run migration **`106_formation_branch_data_and_workflow.sql`** (adds `formation_branch_data`, seeds `branch_formation` workflow template and steps).
- Branch snapshot is stored **per order** (`formation_branch_data.order_id` is unique). Company snapshot remains in `formation_company_data` (unchanged pattern).

## Token-less (unlinked) `POST /submit` — **breaking for portal clients**

- **`formation_type` is required** on every unlinked request. The API **no longer defaults** to `"company"` when the field is missing.
- **Accepted values:** `"company"` | `"branch"` (case-insensitive after trim).
- **Where to send it:**
  - **Preferred:** top-level `formation_type` in the JSON body, alongside `meta_json` and optional `form_version`.
  - **Alternative:** `meta_json.formation_type` if the top-level field is omitted (e.g. single-blob posts). The resolver uses **top-level first**, then `meta_json`.
- **Company Check / company-only portal:** send explicitly `"formation_type": "company"` so behaviour stays aligned with the new validation.

## Token-based submit (email link with `token`)

- **No change to the request body requirement:** the product is determined by **`order_form_requests.formation_type`** stored when the CRM sent the form (must be set to `branch` when issuing a branch form, if you use that flow).
- If `formation_type` is omitted on **send from CRM**, it still defaults to **`company`** for backward compatibility (existing integrations).

## CRM: send order form / brochure

- **`formation_type`** may be omitted (defaults to **company**) or set explicitly to **`company`** or **`branch`** (validated).
- Lead brochure validation (`lead.validation` / brochure send) now allows **`branch`** when `formation_type` is provided.

## Runtime workflow key

- **`order_services.service_key`** for the primary formation line is:
  - **`company_formation`** when `formation_type` is `company`
  - **`branch_formation`** when `formation_type` is `branch`
- Secondary lines (secretarial, tax, etc.) are unchanged.

## Branch order-form JSON (portal)

- The **`formation_branch_data`** row stores **`raw_payload_json`** plus best-effort columns (`parent_company_legal_name`, `business_name_ireland`, `parent_jurisdiction`, `parent_registration_number`).
- **Field paths are not final:** `formation-branch-extract.js` uses multiple candidate paths until the Branch portal schema is fixed. Expect to adjust mappings later without changing the overall pipeline.

## Lead auto-create (unlinked job)

- Lead **`company_name`** for branch submissions prefers **`parent_company_legal_name`** / **`mother_company_legal_name`**, then falls back to generic `company_name` paths.
- CRM **formation sub-service** dropdown matching for branch looks for options whose label **contains `branch`** (and formation/form wording). If your CRM labels differ, you may need a data or label tweak for sub-service auto-mapping.

## Files touched (for your review)

- `order-form-request.validation.js` — unlinked `formation_type` required; allowlist `company` / `branch`; `resolveFormationTypeFromUnlinkedBody`.
- `order-form-request.service.js` — `extractServicesFromSubmission` + submit/revision/unlinked/lead payload paths.
- `formation-type.constants.js`, `formation-branch-extract.js`, `formation-branch-data.repository.js`
- `106_formation_branch_data_and_workflow.sql`
- `lead.validation.js` — brochure / send paths that mentioned `formation_type`
