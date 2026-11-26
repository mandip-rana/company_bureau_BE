-- Extend business-name-registration snapshot for final portal JSON mapping.

ALTER TABLE formation_business_data
  ADD COLUMN IF NOT EXISTS client_company_name TEXT;

ALTER TABLE formation_business_data
  ADD COLUMN IF NOT EXISTS business_name_required TEXT;

ALTER TABLE formation_business_data
  ADD COLUMN IF NOT EXISTS nature_of_business TEXT;

COMMENT ON COLUMN formation_business_data.client_company_name IS 'client_details.company_name from business form.';
COMMENT ON COLUMN formation_business_data.business_name_required IS 'business_details.name_required from business form.';
COMMENT ON COLUMN formation_business_data.nature_of_business IS 'business_details.nature_of_business from business form.';
