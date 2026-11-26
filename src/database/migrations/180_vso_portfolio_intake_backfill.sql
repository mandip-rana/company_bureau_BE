-- Backfill VSO portfolio intake fields from additional_one_off_service_snapshots (existing orders).

UPDATE service_portfolios p
SET
  trading_status = COALESCE(p.trading_status, s.trading_status),
  has_registered_business_names = COALESCE(p.has_registered_business_names, s.has_registered_business_names),
  notes = COALESCE(NULLIF(TRIM(p.notes), ''), NULLIF(TRIM(s.further_information), '')),
  annual_return_outstanding = COALESCE(
    p.annual_return_outstanding,
    CASE
      WHEN s.annual_return_filing_addon_selected IS TRUE THEN TRUE
      WHEN LOWER(COALESCE(s.annual_return_status, '')) LIKE '%proceed%' THEN TRUE
      WHEN LOWER(COALESCE(s.annual_return_status, '')) IN ('yes', 'true') THEN FALSE
      WHEN LOWER(COALESCE(s.annual_return_status, '')) IN ('no', 'false') THEN TRUE
      WHEN LOWER(COALESCE(s.annual_return_status, '')) LIKE '%outstanding%' THEN TRUE
      ELSE NULL
    END
  ),
  portfolio_metadata = COALESCE(p.portfolio_metadata, '{}'::jsonb) || jsonb_build_object(
    'vso_intake',
    COALESCE(p.portfolio_metadata -> 'vso_intake', '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'trading_status', COALESCE(p.trading_status, s.trading_status),
      'has_registered_business_names', COALESCE(p.has_registered_business_names, s.has_registered_business_names),
      'registered_business_names', s.registered_business_names,
      'business_names_option', s.business_names_option,
      'annual_return_status', s.annual_return_status,
      'annual_return_status_price', s.annual_return_status_price,
      'annual_return_filing_addon_type', s.annual_return_filing_addon_type,
      'annual_return_filing_addon_selected', s.annual_return_filing_addon_selected,
      'eligibility_assets_above_150', s.eligibility_assets_above_150,
      'consent_confirmed', s.consent_confirmed,
      'further_information', s.further_information,
      'tax_number', s.tax_number,
      'cessation_of_trading_date', s.cessation_of_trading_date,
      'num_beneficial_owners', s.num_beneficial_owners,
      'beneficial_owners', s.beneficial_owners_json
    ))
  )
FROM additional_one_off_service_snapshots s
WHERE s.order_service_id = p.order_service_id
  AND p.service_key = 'voluntary_strike_off_aos';
