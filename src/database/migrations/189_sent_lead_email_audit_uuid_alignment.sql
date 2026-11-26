-- Align sent_reliance_letter (and related sent_* audit tables) with UUID core ids.
-- Fixes: fk_sent_reliance_letter_lead_id violations after leads UUID migration.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'leads'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    RAISE EXCEPTION
      'Migration 189 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- sent_reliance_letter.lead_id → UUID FK → leads(id)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  lead_id_type text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'sent_reliance_letter'
  ) THEN
    RETURN;
  END IF;

  SELECT data_type
    INTO lead_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'sent_reliance_letter'
    AND column_name = 'lead_id';

  IF lead_id_type IS NULL OR lead_id_type = 'uuid' THEN
    NULL;
  ELSE
    ALTER TABLE sent_reliance_letter
      ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    UPDATE sent_reliance_letter s
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE s.lead_id_uuid IS NULL
      AND (
        l.id::text = s.lead_id::text
        OR l.enquiry_id::text = s.lead_id::text
      );

    DELETE FROM sent_reliance_letter WHERE lead_id_uuid IS NULL;

    ALTER TABLE sent_reliance_letter
      DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_lead_id,
      DROP CONSTRAINT IF EXISTS sent_reliance_letter_lead_id_fkey;

    ALTER TABLE sent_reliance_letter DROP COLUMN lead_id;
    ALTER TABLE sent_reliance_letter RENAME COLUMN lead_id_uuid TO lead_id;
    ALTER TABLE sent_reliance_letter ALTER COLUMN lead_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_sent_reliance_letter_lead_id'
      AND conrelid = 'public.sent_reliance_letter'::regclass
  ) THEN
    ALTER TABLE sent_reliance_letter
      ADD CONSTRAINT fk_sent_reliance_letter_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_sent_reliance_letter_lead_id ON sent_reliance_letter(lead_id);
END $$;

-- onboarding_form_id / reliance_letter_id → UUID (brochure_files.id)
DO $$
DECLARE
  col_type text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'sent_reliance_letter'
  ) THEN
    RETURN;
  END IF;

  SELECT data_type
    INTO col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'sent_reliance_letter'
    AND column_name = 'onboarding_form_id';

  IF col_type IS NULL OR col_type = 'uuid' THEN
    RETURN;
  END IF;

  ALTER TABLE sent_reliance_letter
    ADD COLUMN IF NOT EXISTS onboarding_form_id_uuid UUID,
    ADD COLUMN IF NOT EXISTS reliance_letter_id_uuid UUID;

  UPDATE sent_reliance_letter s
  SET onboarding_form_id_uuid = bf.id
  FROM brochure_files bf
  WHERE s.onboarding_form_id IS NOT NULL
    AND s.onboarding_form_id_uuid IS NULL
    AND bf.id::text = s.onboarding_form_id::text;

  UPDATE sent_reliance_letter s
  SET reliance_letter_id_uuid = bf.id
  FROM brochure_files bf
  WHERE s.reliance_letter_id IS NOT NULL
    AND s.reliance_letter_id_uuid IS NULL
    AND bf.id::text = s.reliance_letter_id::text;

  ALTER TABLE sent_reliance_letter
    DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_onboarding_form_id,
    DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_reliance_letter_id;

  ALTER TABLE sent_reliance_letter
    DROP COLUMN IF EXISTS onboarding_form_id,
    DROP COLUMN IF EXISTS reliance_letter_id;

  ALTER TABLE sent_reliance_letter RENAME COLUMN onboarding_form_id_uuid TO onboarding_form_id;
  ALTER TABLE sent_reliance_letter RENAME COLUMN reliance_letter_id_uuid TO reliance_letter_id;
END $$;

-- Drop legacy brochure file FKs that break UUID brochure_files ids (audit columns stay nullable).
ALTER TABLE sent_reliance_letter
  DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_onboarding_form_id,
  DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_reliance_letter_id;

-- sent_brochures.lead_id → UUID (when still legacy)
DO $$
DECLARE
  lead_id_type text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'sent_brochures'
  ) THEN
    RETURN;
  END IF;

  SELECT data_type INTO lead_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'sent_brochures'
    AND column_name = 'lead_id';

  IF lead_id_type IS NULL OR lead_id_type = 'uuid' THEN
    NULL;
  ELSE
    ALTER TABLE sent_brochures ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    UPDATE sent_brochures s
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE s.lead_id_uuid IS NULL
      AND (
        l.id::text = s.lead_id::text
        OR l.enquiry_id::text = s.lead_id::text
      );

    DELETE FROM sent_brochures WHERE lead_id_uuid IS NULL;

    ALTER TABLE sent_brochures
      DROP CONSTRAINT IF EXISTS fk_sent_brochures_lead_id,
      DROP CONSTRAINT IF EXISTS fk_sent_brochures_lead,
      DROP CONSTRAINT IF EXISTS sent_brochures_lead_id_fkey;

    ALTER TABLE sent_brochures DROP COLUMN lead_id;
    ALTER TABLE sent_brochures RENAME COLUMN lead_id_uuid TO lead_id;
    ALTER TABLE sent_brochures ALTER COLUMN lead_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_sent_brochures_lead_id'
      AND conrelid = 'public.sent_brochures'::regclass
  ) THEN
    ALTER TABLE sent_brochures
      ADD CONSTRAINT fk_sent_brochures_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_sent_brochures_lead_id ON sent_brochures(lead_id);
END $$;

-- sent_order_forms.lead_id → UUID (when still legacy)
DO $$
DECLARE
  lead_id_type text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'sent_order_forms'
  ) THEN
    RETURN;
  END IF;

  SELECT data_type INTO lead_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'sent_order_forms'
    AND column_name = 'lead_id';

  IF lead_id_type IS NULL OR lead_id_type = 'uuid' THEN
    NULL;
  ELSE
    ALTER TABLE sent_order_forms ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    UPDATE sent_order_forms s
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE s.lead_id_uuid IS NULL
      AND (
        l.id::text = s.lead_id::text
        OR l.enquiry_id::text = s.lead_id::text
      );

    DELETE FROM sent_order_forms WHERE lead_id_uuid IS NULL;

    ALTER TABLE sent_order_forms
      DROP CONSTRAINT IF EXISTS fk_sent_order_forms_lead_id,
      DROP CONSTRAINT IF EXISTS sent_order_forms_lead_id_fkey;

    ALTER TABLE sent_order_forms DROP COLUMN lead_id;
    ALTER TABLE sent_order_forms RENAME COLUMN lead_id_uuid TO lead_id;
    ALTER TABLE sent_order_forms ALTER COLUMN lead_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_sent_order_forms_lead_id'
      AND conrelid = 'public.sent_order_forms'::regclass
  ) THEN
    ALTER TABLE sent_order_forms
      ADD CONSTRAINT fk_sent_order_forms_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_sent_order_forms_lead_id ON sent_order_forms(lead_id);
END $$;

COMMENT ON COLUMN sent_reliance_letter.lead_id IS 'FK to leads.id (UUID).';