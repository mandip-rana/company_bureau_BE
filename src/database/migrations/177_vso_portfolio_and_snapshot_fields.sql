-- VSO portfolio spreadsheet + process mapping columns (Voluntary Strike Off AOS).

-- Order-form intake (additional_one_off_service_snapshots) — queryable VSO fields.
ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS trading_status VARCHAR(80),
  ADD COLUMN IF NOT EXISTS registered_business_names TEXT,
  ADD COLUMN IF NOT EXISTS has_registered_business_names BOOLEAN,
  ADD COLUMN IF NOT EXISTS business_names_option VARCHAR(600),
  ADD COLUMN IF NOT EXISTS annual_return_status VARCHAR(600),
  ADD COLUMN IF NOT EXISTS annual_return_status_price NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS annual_return_filing_addon_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS annual_return_filing_addon_selected BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_pa_client BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_ab_client BOOLEAN,
  ADD COLUMN IF NOT EXISTS eligibility_assets_above_150 BOOLEAN,
  ADD COLUMN IF NOT EXISTS consent_confirmed BOOLEAN,
  ADD COLUMN IF NOT EXISTS further_information TEXT,
  ADD COLUMN IF NOT EXISTS tax_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS cessation_of_trading_date DATE,
  ADD COLUMN IF NOT EXISTS num_beneficial_owners INT,
  ADD COLUMN IF NOT EXISTS beneficial_owners_json JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN additional_one_off_service_snapshots.trading_status IS
  'VSO: never_traded | ceased_trading | traded — from order form trading_tax_status.';
COMMENT ON COLUMN additional_one_off_service_snapshots.has_registered_business_names IS
  'VSO spreadsheet BUSINESS NAME column (Yes/No).';
COMMENT ON COLUMN additional_one_off_service_snapshots.annual_return_filing_addon_type IS
  'VSO AR add-on: full | first when client selected proceed-with-filing option.';

-- Portfolio workflow tracking (service_portfolios) — VSO LIST / SUBMITTED VSO spreadsheet columns.
ALTER TABLE service_portfolios
  ADD COLUMN IF NOT EXISTS application_status VARCHAR(120),
  ADD COLUMN IF NOT EXISTS trading_status VARCHAR(80),
  ADD COLUMN IF NOT EXISTS lono_applied_for_date DATE,
  ADD COLUMN IF NOT EXISTS newspaper_ad_date DATE,
  ADD COLUMN IF NOT EXISTS lono_date DATE,
  ADD COLUMN IF NOT EXISTS date_lodged DATE,
  ADD COLUMN IF NOT EXISTS h15_sent_date DATE,
  ADD COLUMN IF NOT EXISTS h15_received_date DATE,
  ADD COLUMN IF NOT EXISTS cosec_or_abb_client VARCHAR(80),
  ADD COLUMN IF NOT EXISTS has_registered_business_names BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_pa_client BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_ab_client BOOLEAN,
  ADD COLUMN IF NOT EXISTS annual_return_outstanding BOOLEAN,
  ADD COLUMN IF NOT EXISTS tax_filing_outstanding BOOLEAN,
  ADD COLUMN IF NOT EXISTS outstanding_cosec_fees BOOLEAN;

COMMENT ON COLUMN service_portfolios.application_status IS
  'VSO spreadsheet APPLICATION STATUS (e.g. APPLIED FOR LONO, REVENUE QUERY, REGISTERED).';
COMMENT ON COLUMN service_portfolios.lono_applied_for_date IS
  'VSO spreadsheet LONO APPLIED FOR DATE.';
COMMENT ON COLUMN service_portfolios.newspaper_ad_date IS
  'VSO spreadsheet NEWSPAPER AD DATE.';
COMMENT ON COLUMN service_portfolios.lono_date IS
  'VSO spreadsheet LONO DATE (letter of no objection issue date).';
COMMENT ON COLUMN service_portfolios.date_lodged IS
  'VSO SUBMITTED sheet DATE LODGED (CRO H15 submission).';
COMMENT ON COLUMN service_portfolios.cosec_or_abb_client IS
  'VSO spreadsheet COSEC OR ABB CLIENT (COSEC, ABB, ABB & COSEC, etc.).';

CREATE INDEX IF NOT EXISTS idx_service_portfolios_vso_application_status
  ON service_portfolios(application_status)
  WHERE service_key = 'voluntary_strike_off_aos';

CREATE INDEX IF NOT EXISTS idx_service_portfolios_vso_lono_applied_for_date
  ON service_portfolios(lono_applied_for_date)
  WHERE service_key = 'voluntary_strike_off_aos';

CREATE INDEX IF NOT EXISTS idx_service_portfolios_vso_newspaper_ad_date
  ON service_portfolios(newspaper_ad_date)
  WHERE service_key = 'voluntary_strike_off_aos';

CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_vso_service_key
  ON additional_one_off_service_snapshots(service_key)
  WHERE service_key = 'voluntary_strike_off_aos';

-- Backfill VSO snapshot columns from meta_json.
UPDATE additional_one_off_service_snapshots s
SET
  trading_status = COALESCE(
    s.trading_status,
    CASE
      WHEN LOWER(COALESCE(s.meta_json #>> '{trading_tax_status,has_ever_traded}', s.meta_json #>> '{voluntary_strike_off,trading_tax_status,has_ever_traded}', '')) IN ('no', 'false', '0')
        THEN 'never_traded'
      WHEN LOWER(COALESCE(s.meta_json #>> '{trading_tax_status,has_ever_traded}', s.meta_json #>> '{voluntary_strike_off,trading_tax_status,has_ever_traded}', '')) IN ('yes', 'true', '1')
        THEN CASE
          WHEN NULLIF(TRIM(COALESCE(s.meta_json #>> '{trading_tax_status,cessation_of_trading_date}', s.meta_json #>> '{voluntary_strike_off,trading_tax_status,cessation_of_trading_date}', '')), '') IS NOT NULL
            THEN 'ceased_trading'
          ELSE 'traded'
        END
      ELSE NULL
    END
  ),
  registered_business_names = COALESCE(
    s.registered_business_names,
    NULLIF(TRIM(COALESCE(s.meta_json #>> '{company_details,registered_business_names}', s.meta_json ->> 'registered_business_names', s.meta_json #>> '{voluntary_strike_off,registered_business_names}')), '')
  ),
  business_names_option = COALESCE(
    s.business_names_option,
    NULLIF(TRIM(COALESCE(s.meta_json #>> '{company_details,business_names_option}', s.meta_json ->> 'business_names_option', s.meta_json #>> '{voluntary_strike_off,business_names_option}')), '')
  ),
  annual_return_status = COALESCE(
    s.annual_return_status,
    NULLIF(TRIM(COALESCE(s.meta_json ->> 'annual_return_status', s.meta_json #>> '{voluntary_strike_off,annual_return_status}')), '')
  ),
  annual_return_status_price = COALESCE(
    s.annual_return_status_price,
    NULLIF(TRIM(COALESCE(s.meta_json ->> 'annual_return_status_price', s.meta_json #>> '{voluntary_strike_off,annual_return_status_price}')), '')::numeric
  ),
  annual_return_filing_addon_type = COALESCE(
    s.annual_return_filing_addon_type,
    NULLIF(TRIM(COALESCE(s.meta_json ->> 'annual_return_filing_addon_type', s.meta_json #>> '{voluntary_strike_off,annual_return_filing_addon_type}')), '')
  ),
  is_pa_client = COALESCE(
    s.is_pa_client,
    (s.meta_json ->> 'is_pa_client')::boolean,
    (s.meta_json #>> '{voluntary_strike_off,is_pa_client}')::boolean
  ),
  is_ab_client = COALESCE(
    s.is_ab_client,
    (s.meta_json ->> 'is_ab_client')::boolean,
    (s.meta_json #>> '{voluntary_strike_off,is_ab_client}')::boolean
  ),
  further_information = COALESCE(
    s.further_information,
    NULLIF(TRIM(COALESCE(s.meta_json ->> 'further_information', s.meta_json #>> '{voluntary_strike_off,further_information}')), '')
  ),
  tax_number = COALESCE(
    s.tax_number,
    NULLIF(TRIM(COALESCE(s.meta_json #>> '{trading_tax_status,tax_number}', s.meta_json #>> '{voluntary_strike_off,trading_tax_status,tax_number}')), '')
  ),
  num_beneficial_owners = COALESCE(
    s.num_beneficial_owners,
    NULLIF(TRIM(COALESCE(s.meta_json ->> 'num_beneficial_owners', s.meta_json #>> '{voluntary_strike_off,num_beneficial_owners}')), '')::int
  ),
  beneficial_owners_json = CASE
    WHEN s.beneficial_owners_json IS NOT NULL AND s.beneficial_owners_json <> '[]'::jsonb THEN s.beneficial_owners_json
    ELSE COALESCE(s.meta_json -> 'beneficial_owners', s.meta_json #> '{voluntary_strike_off,beneficial_owners}', '[]'::jsonb)
  END
WHERE s.service_key = 'voluntary_strike_off_aos';

UPDATE additional_one_off_service_snapshots s
SET has_registered_business_names = COALESCE(
  s.has_registered_business_names,
  CASE
    WHEN s.registered_business_names IS NOT NULL AND TRIM(s.registered_business_names) <> '' THEN true
    WHEN LOWER(COALESCE(s.business_names_option, '')) LIKE '%yes%' THEN true
    WHEN LOWER(COALESCE(s.business_names_option, '')) LIKE '%no%' THEN false
    ELSE NULL
  END
)
WHERE s.service_key = 'voluntary_strike_off_aos';

UPDATE additional_one_off_service_snapshots s
SET annual_return_filing_addon_selected = COALESCE(
  s.annual_return_filing_addon_selected,
  (s.meta_json ->> 'annual_return_filing_addon_selected')::boolean,
  (s.meta_json #>> '{voluntary_strike_off,annual_return_filing_addon_selected}')::boolean,
  s.annual_return_filing_addon_type IS NOT NULL
)
WHERE s.service_key = 'voluntary_strike_off_aos';

-- Seed portfolio flags from VSO snapshots where portfolio exists.
UPDATE service_portfolios p
SET
  trading_status = COALESCE(p.trading_status, s.trading_status),
  has_registered_business_names = COALESCE(p.has_registered_business_names, s.has_registered_business_names),
  is_pa_client = COALESCE(p.is_pa_client, s.is_pa_client),
  is_ab_client = COALESCE(p.is_ab_client, s.is_ab_client)
FROM additional_one_off_service_snapshots s
WHERE s.order_service_id = p.order_service_id
  AND p.service_key = 'voluntary_strike_off_aos';
