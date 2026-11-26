-- Add 'Archived' and 'Lost Lead' to lead_status_enum so Close Lead and Lead Lost can set status.
-- Idempotent: safe to run multiple times.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'lead_status_enum' AND e.enumlabel = 'Archived'
  ) THEN
    ALTER TYPE lead_status_enum ADD VALUE 'Archived';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'lead_status_enum' AND e.enumlabel = 'Lost Lead'
  ) THEN
    ALTER TYPE lead_status_enum ADD VALUE 'Lost Lead';
  END IF;
END $$;
