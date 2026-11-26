-- Section 137 Bond portfolio: bond start / expiry (expiry = start + 90 days, set by API).

ALTER TABLE service_portfolios
  ADD COLUMN IF NOT EXISTS bond_start_date DATE,
  ADD COLUMN IF NOT EXISTS bond_expiry_date DATE;

COMMENT ON COLUMN service_portfolios.bond_start_date IS
  'Section 137 Bond: bond start date (portfolio visibility).';
COMMENT ON COLUMN service_portfolios.bond_expiry_date IS
  'Section 137 Bond: bond expiry date (bond_start_date + 90 days).';

CREATE INDEX IF NOT EXISTS idx_service_portfolios_section_137_bond_expiry
  ON service_portfolios(bond_expiry_date)
  WHERE portfolio_type = 'section_137_bond_aos';
