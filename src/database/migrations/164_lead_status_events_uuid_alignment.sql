-- Align lead_status_events.lead_id to UUID and strict FK -> leads(id).
-- Keeps CRM UUID-primary behavior and removes legacy numeric/id mismatch paths.

DO $$
DECLARE
  lead_id_type text;
BEGIN
  SELECT data_type
    INTO lead_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'lead_status_events'
    AND column_name = 'lead_id';

  IF lead_id_type IS NULL THEN
    RAISE NOTICE 'lead_status_events.lead_id not found; skipping migration 164';
    RETURN;
  END IF;

  IF lead_id_type <> 'uuid' THEN
    ALTER TABLE lead_status_events
      ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    -- Prefer direct leads.id match; fallback for old rows that stored enquiry_id in lead_status_events.lead_id.
    UPDATE lead_status_events lse
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE lse.lead_id_uuid IS NULL
      AND (
        l.id::text = lse.lead_id::text
        OR l.enquiry_id::text = lse.lead_id::text
      );

    DELETE FROM lead_status_events WHERE lead_id_uuid IS NULL;

    ALTER TABLE lead_status_events
      DROP CONSTRAINT IF EXISTS fk_lead_status_events_lead_id,
      DROP CONSTRAINT IF EXISTS lead_status_events_lead_id_fkey;

    ALTER TABLE lead_status_events
      DROP COLUMN lead_id;

    ALTER TABLE lead_status_events
      RENAME COLUMN lead_id_uuid TO lead_id;

    ALTER TABLE lead_status_events
      ALTER COLUMN lead_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_lead_status_events_lead_id'
      AND conrelid = 'public.lead_status_events'::regclass
  ) THEN
    ALTER TABLE lead_status_events
      ADD CONSTRAINT fk_lead_status_events_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_lead_status_events_lead_id ON lead_status_events(lead_id);
END $$;

