-- Align order-form request/submission tables with UUID core ids (leads, order_form_requests).
-- Fixes: fk_order_form_requests_lead_id / fk_order_form_unlinked_lead_id violations after UUID migration.
-- Idempotent: safe to run on DBs that are already fully UUID-aligned.

-- ---------------------------------------------------------------------------
-- Prerequisite: core leads.id must be UUID (app creates UUID leads).
-- ---------------------------------------------------------------------------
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
      'Migration 150 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_form_requests.lead_id → UUID + FK → leads(id)
-- ---------------------------------------------------------------------------
ALTER TABLE order_form_requests DROP CONSTRAINT IF EXISTS fk_order_form_requests_lead_id;
ALTER TABLE order_form_requests DROP CONSTRAINT IF EXISTS order_form_requests_lead_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_requests'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_requests DROP COLUMN lead_id;
    ALTER TABLE order_form_requests
      ADD COLUMN lead_id UUID NOT NULL REFERENCES leads(id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_requests'::regclass
      AND contype = 'f'
      AND conname = 'fk_order_form_requests_lead_id'
  ) THEN
    ALTER TABLE order_form_requests
      ADD CONSTRAINT fk_order_form_requests_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id);
  END IF;
END $$;

-- order_form_requests.id → UUID (when still bigint/serial)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_requests'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_requests DROP CONSTRAINT IF EXISTS order_form_requests_pkey;
    ALTER TABLE order_form_requests DROP COLUMN id;
    ALTER TABLE order_form_requests
      ADD COLUMN id UUID PRIMARY KEY DEFAULT gen_random_uuid();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_form_submissions: lead_id, order_form_request_id → UUID
-- ---------------------------------------------------------------------------
ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS order_form_submissions_lead_id_fkey;
ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS order_form_submissions_order_form_request_id_fkey;
ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS fk_order_form_submissions_lead_id;
ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS fk_order_form_submissions_request_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_submissions'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_submissions DROP COLUMN lead_id;
    ALTER TABLE order_form_submissions
      ADD COLUMN lead_id UUID NOT NULL REFERENCES leads(id);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_submissions'
      AND column_name = 'order_form_request_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS order_form_submissions_order_form_request_id_key;
    ALTER TABLE order_form_submissions DROP COLUMN order_form_request_id;
    ALTER TABLE order_form_submissions
      ADD COLUMN order_form_request_id UUID NOT NULL UNIQUE REFERENCES order_form_requests(id);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_submissions'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_submissions DROP CONSTRAINT IF EXISTS order_form_submissions_pkey;
    ALTER TABLE order_form_submissions DROP COLUMN id;
    ALTER TABLE order_form_submissions
      ADD COLUMN id UUID PRIMARY KEY DEFAULT gen_random_uuid();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_form_unlinked: re-bind FKs to UUID parents (repair partial 149 runs)
-- ---------------------------------------------------------------------------
ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS fk_order_form_unlinked_lead_id;
ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS order_form_unlinked_lead_id_fkey;
ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS fk_order_form_unlinked_request_id;
ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS order_form_unlinked_order_form_request_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_unlinked'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_unlinked DROP COLUMN lead_id;
    ALTER TABLE order_form_unlinked
      ADD COLUMN lead_id UUID REFERENCES leads(id) ON DELETE SET NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_unlinked'
      AND column_name = 'order_form_request_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_unlinked DROP COLUMN order_form_request_id;
    ALTER TABLE order_form_unlinked
      ADD COLUMN order_form_request_id UUID REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_unlinked'::regclass
      AND conname = 'fk_order_form_unlinked_lead_id'
  ) THEN
    ALTER TABLE order_form_unlinked
      ADD CONSTRAINT fk_order_form_unlinked_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_unlinked'::regclass
      AND conname = 'fk_order_form_unlinked_request_id'
  ) THEN
    ALTER TABLE order_form_unlinked
      ADD CONSTRAINT fk_order_form_unlinked_request_id
      FOREIGN KEY (order_form_request_id) REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_form_revision_history (if present)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.order_form_revision_history') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_lead_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_order_form_revision_history_lead_id;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_lead_id;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_revision_history'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_revision_history DROP COLUMN lead_id;
    ALTER TABLE order_form_revision_history
      ADD COLUMN lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES leads(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_order_form_revision_history_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_form_requests_lead_id ON order_form_requests(lead_id);
CREATE INDEX IF NOT EXISTS idx_order_form_submissions_lead_id ON order_form_submissions(lead_id);
