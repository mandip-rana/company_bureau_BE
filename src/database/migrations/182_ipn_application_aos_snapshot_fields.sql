-- IPN Application AOS order-form intake (additional_one_off_service_snapshots; no portfolio).

ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS ipn_count INT,
  ADD COLUMN IF NOT EXISTS individuals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subtotal_inc_vat NUMERIC(12, 2);

COMMENT ON COLUMN additional_one_off_service_snapshots.ipn_count IS
  'IPN Application AOS: number of individuals on the order form.';
COMMENT ON COLUMN additional_one_off_service_snapshots.individuals_json IS
  'IPN Application AOS: normalized individuals array from order form.';
COMMENT ON COLUMN additional_one_off_service_snapshots.subtotal_inc_vat IS
  'IPN Application AOS: final line price inc VAT from order form subtotal.';

CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_ipn_application_service_key
  ON additional_one_off_service_snapshots(service_key)
  WHERE service_key = 'ipn_application_aos';

UPDATE additional_one_off_service_snapshots s
SET
  ipn_count = COALESCE(
    NULLIF(TRIM(s.meta_json ->> 'ipn_count'), '')::int,
    jsonb_array_length(COALESCE(s.meta_json -> 'individuals', '[]'::jsonb))
  ),
  individuals_json = COALESCE(s.meta_json -> 'individuals', '[]'::jsonb),
  subtotal_inc_vat = COALESCE(
    NULLIF(TRIM(s.meta_json ->> 'subtotal_inc_vat'), '')::numeric,
    NULLIF(
      regexp_replace(
        TRIM(COALESCE(s.meta_json #>> '{subtotal,price}', s.meta_json ->> 'subtotal')),
        '[^0-9.]',
        '',
        'g'
      ),
      ''
    )::numeric
  ),
  special_instructions = CASE
    WHEN LOWER(TRIM(COALESCE(s.meta_json ->> 'special_instructions', ''))) IN ('', 'na', 'n/a', 'n.a.', 'none', 'nil', '-')
      THEN NULL
    ELSE NULLIF(TRIM(s.meta_json ->> 'special_instructions'), '')
  END
WHERE s.service_key = 'ipn_application_aos';
