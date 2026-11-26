-- Allow PUT /leads/:id/status with "Onboarding Received" (already in API validation).
-- Idempotent: safe to run multiple times.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'lead_status_enum' AND e.enumlabel = 'Onboarding Received'
  ) THEN
    ALTER TYPE lead_status_enum ADD VALUE 'Onboarding Received';
  END IF;
END $$;
