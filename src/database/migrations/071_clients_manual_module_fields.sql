-- Extend clients table for manual client module payload shape.
-- Backward compatible with existing client conversion flow.

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS company_type VARCHAR(100),
  ADD COLUMN IF NOT EXISTS client_type VARCHAR(100),
  ADD COLUMN IF NOT EXISTS client_source VARCHAR(100),
  ADD COLUMN IF NOT EXISTS contact_name VARCHAR(200),
  ADD COLUMN IF NOT EXISTS address_line_1 VARCHAR(255),
  ADD COLUMN IF NOT EXISTS address_line_2 VARCHAR(255),
  ADD COLUMN IF NOT EXISTS city VARCHAR(120),
  ADD COLUMN IF NOT EXISTS postal_code VARCHAR(50),
  ADD COLUMN IF NOT EXISTS state VARCHAR(120),
  ADD COLUMN IF NOT EXISTS country VARCHAR(120),
  ADD COLUMN IF NOT EXISTS marketing_consent BOOLEAN,
  ADD COLUMN IF NOT EXISTS marketing_opt_out BOOLEAN,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Backfill contact_name from legacy field where possible.
UPDATE clients
SET contact_name = COALESCE(contact_name, primary_contact_name)
WHERE contact_name IS NULL;

ALTER TABLE clients
ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;