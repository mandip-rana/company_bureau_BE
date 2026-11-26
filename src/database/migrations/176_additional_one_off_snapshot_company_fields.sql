-- Annual return AOS order forms: company_incorporation_date + company_registration_number.

ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS company_incorporation_date DATE,
  ADD COLUMN IF NOT EXISTS company_registration_number VARCHAR(80);

COMMENT ON COLUMN additional_one_off_service_snapshots.company_incorporation_date IS
  'From order form company_details.company_incorporation_date (first/full annual return AOS).';
COMMENT ON COLUMN additional_one_off_service_snapshots.company_registration_number IS
  'CRO company number from order form company_details.company_registration_number.';

-- Backfill from stored meta_json where columns are empty.
UPDATE additional_one_off_service_snapshots s
SET
  company_incorporation_date = COALESCE(
    s.company_incorporation_date,
    NULLIF(TRIM(s.meta_json #>> '{company_details,company_incorporation_date}'), '')::date,
    NULLIF(TRIM(s.meta_json ->> 'company_incorporation_date'), '')::date
  ),
  company_registration_number = COALESCE(
    NULLIF(TRIM(s.company_registration_number), ''),
    NULLIF(TRIM(s.meta_json #>> '{company_details,company_registration_number}'), ''),
    NULLIF(TRIM(s.meta_json ->> 'company_registration_number'), ''),
    NULLIF(TRIM(s.meta_json #>> '{company_details,registration_number}'), ''),
    NULLIF(TRIM(s.meta_json ->> 'registration_number'), '')
  )
WHERE s.meta_json IS NOT NULL;

UPDATE service_portfolios p
SET company_number = COALESCE(
  NULLIF(TRIM(p.company_number), ''),
  s.company_registration_number
)
FROM additional_one_off_service_snapshots s
WHERE s.order_service_id = p.order_service_id
  AND s.company_registration_number IS NOT NULL
  AND TRIM(s.company_registration_number) <> '';
