-- Company formation: persist beneficial owners from order-form JSON (RBO / AML).

ALTER TABLE formation_company_data
  ADD COLUMN IF NOT EXISTS beneficial_owners JSONB,
  ADD COLUMN IF NOT EXISTS num_beneficial_owners INT;

COMMENT ON COLUMN formation_company_data.beneficial_owners IS 'Normalized beneficial_owners[] from company formation order form (after same_as_shareholder expansion).';
COMMENT ON COLUMN formation_company_data.num_beneficial_owners IS 'Count from order form num_beneficial_owners or beneficial_owners array length.';
