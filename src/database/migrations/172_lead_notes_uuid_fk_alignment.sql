-- Align lead_notes.lead_id (and optional created_by_user_id) to UUID FKs after leads/users UUID migration.

DO $$
DECLARE
  lead_id_type text;
  ln_user_col_type text;
  users_id_type text;
BEGIN
  SELECT data_type
    INTO lead_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'lead_notes'
    AND column_name = 'lead_id';

  IF lead_id_type IS NULL THEN
    RAISE NOTICE 'lead_notes.lead_id not found; skipping migration 172';
    RETURN;
  END IF;

  IF lead_id_type <> 'uuid' THEN
    ALTER TABLE lead_notes
      ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    UPDATE lead_notes ln
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE ln.lead_id_uuid IS NULL
      AND (
        l.id::text = ln.lead_id::text
        OR l.enquiry_id::text = ln.lead_id::text
      );

    DELETE FROM lead_notes WHERE lead_id_uuid IS NULL;

    ALTER TABLE lead_notes
      DROP CONSTRAINT IF EXISTS fk_lead_notes_lead_id,
      DROP CONSTRAINT IF EXISTS lead_notes_lead_id_fkey;

    ALTER TABLE lead_notes DROP COLUMN lead_id;
    ALTER TABLE lead_notes RENAME COLUMN lead_id_uuid TO lead_id;
    ALTER TABLE lead_notes ALTER COLUMN lead_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_lead_notes_lead_id'
      AND conrelid = 'public.lead_notes'::regclass
  ) THEN
    ALTER TABLE lead_notes
      ADD CONSTRAINT fk_lead_notes_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_lead_notes_lead_id ON lead_notes(lead_id);

  SELECT data_type
    INTO ln_user_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'lead_notes'
    AND column_name = 'created_by_user_id';

  IF ln_user_col_type IS NULL OR ln_user_col_type = 'uuid' THEN
    RETURN;
  END IF;

  SELECT data_type
    INTO users_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'users'
    AND column_name = 'id';

  IF users_id_type = 'uuid' THEN
  ALTER TABLE lead_notes
    ADD COLUMN IF NOT EXISTS created_by_user_id_uuid UUID;

  UPDATE lead_notes ln
  SET created_by_user_id_uuid = u.id
  FROM users u
  WHERE ln.created_by_user_id IS NOT NULL
    AND ln.created_by_user_id_uuid IS NULL
    AND u.id::text = ln.created_by_user_id::text;

  UPDATE lead_notes
  SET created_by_user_id_uuid = NULL
  WHERE created_by_user_id IS NOT NULL
    AND created_by_user_id_uuid IS NULL;

  ALTER TABLE lead_notes
    DROP CONSTRAINT IF EXISTS lead_notes_created_by_user_id_fkey;

  ALTER TABLE lead_notes DROP COLUMN created_by_user_id;
  ALTER TABLE lead_notes RENAME COLUMN created_by_user_id_uuid TO created_by_user_id;

  ALTER TABLE lead_notes
    ADD CONSTRAINT lead_notes_created_by_user_id_fkey
    FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;
