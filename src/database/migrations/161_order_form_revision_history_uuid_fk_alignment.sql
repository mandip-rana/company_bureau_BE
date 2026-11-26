-- Align order_form_revision_history FK columns with UUID core tables.
-- Fixes: fk_ofr_history_lead_id / fk_order_form_revision_history_* violations on order-form revision.
-- Idempotent: safe when columns are already UUID.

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
      'Migration 161 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    RAISE EXCEPTION
      'Migration 161 requires public.orders.id to be UUID. Run migration 152 first.';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.order_form_revision_history') IS NULL THEN
    RETURN;
  END IF;

  -- Drop all known legacy / abbreviated FK constraint names (demo DB variants).
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_lead_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_order_form_revision_history_lead_id;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_lead_id;

  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_order_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_order_form_revision_history_order_id;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_order_id;

  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_order_form_request_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_order_form_request_id;

  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_order_form_submission_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_order_form_submission_id;

  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS order_form_revision_history_updated_by_user_id_fkey;
  ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS fk_ofr_history_updated_by_user_id;

  -- lead_id → UUID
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

  -- order_id → UUID
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_revision_history'
      AND column_name = 'order_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_revision_history DROP CONSTRAINT IF EXISTS uq_order_form_revision_history_order_revision;
    ALTER TABLE order_form_revision_history DROP COLUMN order_id;
    ALTER TABLE order_form_revision_history
      ADD COLUMN order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE;
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT uq_order_form_revision_history_order_revision UNIQUE (order_id, revision_number);
  END IF;

  -- order_form_request_id → UUID
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_revision_history'
      AND column_name = 'order_form_request_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_revision_history DROP COLUMN order_form_request_id;
    ALTER TABLE order_form_revision_history
      ADD COLUMN order_form_request_id UUID REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;

  -- order_form_submission_id → UUID
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_revision_history'
      AND column_name = 'order_form_submission_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_revision_history DROP COLUMN order_form_submission_id;
    ALTER TABLE order_form_revision_history
      ADD COLUMN order_form_submission_id UUID REFERENCES order_form_submissions(id) ON DELETE SET NULL;
  END IF;

  -- updated_by_user_id → UUID
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_revision_history'
      AND column_name = 'updated_by_user_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_revision_history DROP COLUMN updated_by_user_id;
    ALTER TABLE order_form_revision_history
      ADD COLUMN updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
  END IF;

  -- Re-bind FKs when columns are UUID but constraints were missing / stale.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES leads(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_ofr_history_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES orders(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_ofr_history_order_id
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES order_form_requests(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_ofr_history_order_form_request_id
      FOREIGN KEY (order_form_request_id) REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES order_form_submissions(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_ofr_history_order_form_submission_id
      FOREIGN KEY (order_form_submission_id) REFERENCES order_form_submissions(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.order_form_revision_history'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES users(id)%'
  ) THEN
    ALTER TABLE order_form_revision_history
      ADD CONSTRAINT fk_ofr_history_updated_by_user_id
      FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_form_revision_history_lead_id
  ON order_form_revision_history(lead_id);
CREATE INDEX IF NOT EXISTS idx_order_form_revision_history_order_id
  ON order_form_revision_history(order_id);
