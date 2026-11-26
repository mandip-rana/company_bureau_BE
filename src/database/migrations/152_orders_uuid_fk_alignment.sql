-- Align orders.lead_id / orders.client_id with UUID core tables (leads, clients).
-- Fixes: fk_orders_lead_id violations on order-form submit after partial UUID migration.
-- Idempotent: safe when columns are already UUID.

-- ---------------------------------------------------------------------------
-- Prerequisite: core parents must be UUID (new demo/staging UUID DB).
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
      'Migration 152 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'clients'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    RAISE EXCEPTION
      'Migration 152 requires public.clients.id to be UUID. Run core UUID migration for clients first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- orders.lead_id → UUID + FK → leads(id)
-- ---------------------------------------------------------------------------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS fk_orders_lead_id;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_lead_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE orders DROP COLUMN lead_id;
    ALTER TABLE orders
      ADD COLUMN lead_id UUID REFERENCES leads(id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'f'
      AND conname = 'fk_orders_lead_id'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT fk_orders_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_orders_lead_id ON orders(lead_id) WHERE lead_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- orders.client_id → UUID + FK → clients(id)
-- ---------------------------------------------------------------------------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS fk_orders_client_id;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_client_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'client_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE orders DROP COLUMN client_id;
    ALTER TABLE orders
      ADD COLUMN client_id UUID REFERENCES clients(id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'f'
      AND conname = 'fk_orders_client_id'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT fk_orders_client_id
      FOREIGN KEY (client_id) REFERENCES clients(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders(client_id) WHERE client_id IS NOT NULL;

COMMENT ON COLUMN orders.lead_id IS 'Source lead for this order (UUID, FK to leads.id).';
COMMENT ON COLUMN orders.client_id IS 'Client for this order (UUID, FK to clients.id).';
