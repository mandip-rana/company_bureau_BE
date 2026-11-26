-- Align order_form_unlinked FK columns with UUID core ids.
-- This migration is idempotent and safe for partially-migrated environments.

-- lead_id must be UUID -> leads(id)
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
    ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS fk_order_form_unlinked_lead_id;
    ALTER TABLE order_form_unlinked DROP COLUMN lead_id;
    ALTER TABLE order_form_unlinked
      ADD COLUMN lead_id UUID REFERENCES leads(id) ON DELETE SET NULL;
  END IF;
END $$;

-- order_form_request_id must be UUID -> order_form_requests(id)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_form_unlinked'
      AND column_name = 'order_form_request_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_form_unlinked DROP CONSTRAINT IF EXISTS fk_order_form_unlinked_request_id;
    ALTER TABLE order_form_unlinked DROP COLUMN order_form_request_id;
    ALTER TABLE order_form_unlinked
      ADD COLUMN order_form_request_id UUID REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Ensure FK constraints exist even if columns were already UUID.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_order_form_unlinked_lead_id'
      AND conrelid = 'order_form_unlinked'::regclass
  ) THEN
    ALTER TABLE order_form_unlinked
      ADD CONSTRAINT fk_order_form_unlinked_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_order_form_unlinked_request_id'
      AND conrelid = 'order_form_unlinked'::regclass
  ) THEN
    ALTER TABLE order_form_unlinked
      ADD CONSTRAINT fk_order_form_unlinked_request_id
      FOREIGN KEY (order_form_request_id) REFERENCES order_form_requests(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_form_unlinked_lead_id
  ON order_form_unlinked(lead_id)
  WHERE lead_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_form_unlinked_order_form_request_id
  ON order_form_unlinked(order_form_request_id)
  WHERE order_form_request_id IS NOT NULL;
