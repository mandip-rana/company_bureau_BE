-- Order form request flow enhancements:
-- 1) opened state tracking
-- 2) form versioning
-- 3) richer structured company data + derived flags

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'order_form_request_status_enum' AND e.enumlabel = 'opened'
  ) THEN
    ALTER TYPE order_form_request_status_enum ADD VALUE 'opened';
  END IF;
END $$;

ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS form_version VARCHAR(50) NOT NULL DEFAULT 'v1';

ALTER TABLE order_form_submissions
  ADD COLUMN IF NOT EXISTS form_version VARCHAR(50) NOT NULL DEFAULT 'v1';

ALTER TABLE formation_company_data
  ADD COLUMN IF NOT EXISTS client_type VARCHAR(100),
  ADD COLUMN IF NOT EXISTS has_reliance_letter BOOLEAN,
  ADD COLUMN IF NOT EXISTS bond_required BOOLEAN,
  ADD COLUMN IF NOT EXISTS company_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS formation_subtype VARCHAR(100),
  ADD COLUMN IF NOT EXISTS derived_flags JSONB;
