-- PA onboarding: new status + optional lead classification on enquiries.
-- Idempotent: safe to run multiple times.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'lead_status_enum' AND e.enumlabel = 'Onboarding Sent'
  ) THEN
    ALTER TYPE lead_status_enum ADD VALUE 'Onboarding Sent';
  END IF;
END $$;

ALTER TABLE enquiries
  ADD COLUMN IF NOT EXISTS lead_type VARCHAR(100);
