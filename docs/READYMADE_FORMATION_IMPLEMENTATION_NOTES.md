# Readymade formation (DAC) — implementation notes

## Summary

Readymade **Designated Activity Company** orders use the same submit/revision pipeline as Company / Branch. **`formation_type: "readymade"`** maps to **`order_services.service_key = readymade_formation`** (existing CRM template). Structured fields are stored in **`formation_readymade_data`** plus full **`raw_payload_json`**.

## Database

- Migration: **`110_formation_readymade_data.sql`** — creates **`formation_readymade_data`** (`order_id` unique FK → `orders`).
- Apply after **`106`** (branch). Workflow stages come from your existing **`readymade_formation`** seed, not from this migration.

## Portal / API

- **Unlinked submit:** send **`formation_type": "readymade"`** (required with other types per unlinked rules).
- **Extractor:** **`formation-readymade-extract.js`** — paths mirror the paper form (existing / proposed name, objectives, registered office, NACE update, shares). Adjust when the portal JSON is finalised.

## Order header / AML

- **`extractCompanyData`** runs for readymade so director/shareholder meta continues to feed AML-style flags where the payload matches the standard shape.
- **`companyName`** on the extracted snapshot prefers **`proposed_new_name`**, then **`existing_company_name`**, then standard **`company_name`** paths.

## Files

- `formation-type.constants.js` — **`readymade` → `readymade_formation`** (also **`express` / `uk`** mapped for future use).
- `formation-readymade-data.repository.js`, `formation-readymade-extract.js`
- `order-form-request.service.js` — submit, revision, unlinked lead builder (readymade sub-service matching).
