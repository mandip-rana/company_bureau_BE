-- Tax Registration AOS order-form intake (additional_one_off_service_snapshots).

ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS director_residency_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS is_irish_resident BOOLEAN,
  ADD COLUMN IF NOT EXISTS has_irish_based_director_or_employee BOOLEAN,
  ADD COLUMN IF NOT EXISTS vat_registration_selected BOOLEAN,
  ADD COLUMN IF NOT EXISTS vat_registration_option VARCHAR(600),
  ADD COLUMN IF NOT EXISTS vat_registration_price NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS special_instructions TEXT;

COMMENT ON COLUMN additional_one_off_service_snapshots.director_residency_name IS
  'Tax Registration AOS: director name from director_residency block.';
COMMENT ON COLUMN additional_one_off_service_snapshots.vat_registration_selected IS
  'Tax Registration AOS: whether client selected VAT registration add-on on order form.';

CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_tax_registration_service_key
  ON additional_one_off_service_snapshots(service_key)
  WHERE service_key = 'tax_registration_aos';

-- Backfill Tax Registration snapshot columns from meta_json (vat_registration may be scalar or JSON array).
UPDATE additional_one_off_service_snapshots s
SET
  director_residency_name = NULLIF(TRIM(s.meta_json #>> '{director_residency,directors_name}'), ''),
  is_irish_resident = CASE
    WHEN LOWER(TRIM(s.meta_json #>> '{director_residency,is_irish_resident}')) IN ('yes', 'true', '1') THEN TRUE
    WHEN LOWER(TRIM(s.meta_json #>> '{director_residency,is_irish_resident}')) IN ('no', 'false', '0') THEN FALSE
    ELSE NULL
  END,
  has_irish_based_director_or_employee = CASE
    WHEN LOWER(TRIM(s.meta_json #>> '{director_residency,has_irish_based_director_or_employee}')) IN ('yes', 'true', '1') THEN TRUE
    WHEN LOWER(TRIM(s.meta_json #>> '{director_residency,has_irish_based_director_or_employee}')) IN ('no', 'false', '0') THEN FALSE
    ELSE NULL
  END,
  vat_registration_option = COALESCE(
    NULLIF(TRIM(s.meta_json ->> 'vat_registration_label'), ''),
    NULLIF(TRIM(split_part(vat.vat_piped_line, '|', 1)), '')
  ),
  vat_registration_price = COALESCE(
    NULLIF(
      regexp_replace(TRIM(split_part(vat.vat_piped_line, '|', 2)), '[^0-9.]', '', 'g'),
      ''
    )::numeric,
    NULLIF(TRIM(s.meta_json ->> 'vat_registration_price'), '')::numeric
  ),
  vat_registration_selected = COALESCE(
    (s.meta_json ->> 'vat_registration_selected')::boolean,
    vat.vat_piped_line IS NOT NULL AND TRIM(vat.vat_piped_line) <> '',
    FALSE
  ),
  special_instructions = CASE
    WHEN LOWER(TRIM(COALESCE(s.meta_json ->> 'special_instructions', ''))) IN ('', 'na', 'n/a', 'n.a.', 'none', 'nil', '-')
      THEN NULL
    ELSE NULLIF(TRIM(s.meta_json ->> 'special_instructions'), '')
  END
FROM (
  SELECT
    s2.id,
    CASE
      WHEN jsonb_typeof(s2.meta_json -> 'vat_registration') = 'array'
        THEN NULLIF(TRIM(s2.meta_json -> 'vat_registration' ->> 0), '')
      ELSE NULLIF(TRIM(s2.meta_json ->> 'vat_registration'), '')
    END AS vat_piped_line
  FROM additional_one_off_service_snapshots s2
  WHERE s2.service_key = 'tax_registration_aos'
) vat
WHERE s.id = vat.id
  AND s.service_key = 'tax_registration_aos';
