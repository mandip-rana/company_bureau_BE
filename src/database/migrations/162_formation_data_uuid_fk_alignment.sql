-- Align formation snapshot tables with UUID core ids (leads, orders, order_form_requests).
-- Fixes: fk_formation_company_data_lead_id and related FK violations on order-form submit/revision.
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
      'Migration 162 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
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
      'Migration 162 requires public.orders.id to be UUID. Run migration 152 first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- formation_company_data (lead_id + order_form_request_id; no order_id)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.formation_company_data') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE formation_company_data DROP CONSTRAINT IF EXISTS formation_company_data_lead_id_fkey;
  ALTER TABLE formation_company_data DROP CONSTRAINT IF EXISTS fk_formation_company_data_lead_id;
  ALTER TABLE formation_company_data DROP CONSTRAINT IF EXISTS formation_company_data_order_form_request_id_fkey;
  ALTER TABLE formation_company_data DROP CONSTRAINT IF EXISTS fk_formation_company_data_order_form_request_id;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'formation_company_data'
      AND column_name = 'lead_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE formation_company_data DROP COLUMN lead_id;
    ALTER TABLE formation_company_data
      ADD COLUMN lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'formation_company_data'
      AND column_name = 'order_form_request_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE formation_company_data DROP COLUMN order_form_request_id;
    ALTER TABLE formation_company_data
      ADD COLUMN order_form_request_id UUID NOT NULL REFERENCES order_form_requests(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.formation_company_data'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES leads(id)%'
  ) THEN
    ALTER TABLE formation_company_data
      ADD CONSTRAINT fk_formation_company_data_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.formation_company_data'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) LIKE '%REFERENCES order_form_requests(id)%'
  ) THEN
    ALTER TABLE formation_company_data
      ADD CONSTRAINT fk_formation_company_data_order_form_request_id
      FOREIGN KEY (order_form_request_id) REFERENCES order_form_requests(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_formation_company_data_lead_id ON formation_company_data(lead_id);
CREATE INDEX IF NOT EXISTS idx_formation_company_data_order_form_request_id
  ON formation_company_data(order_form_request_id);

-- ---------------------------------------------------------------------------
-- formation_* tables keyed by order_id (branch, readymade, uk, express, business)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  uq_name TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'formation_branch_data',
    'formation_readymade_data',
    'formation_uk_data',
    'formation_express_data',
    'formation_business_data'
  ]
  LOOP
    IF to_regclass(format('public.%I', t)) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I',
      t,
      t || '_lead_id_fkey'
    );
    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS fk_%I_lead_id',
      t,
      t
    );
    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I',
      t,
      t || '_order_id_fkey'
    );
    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS fk_%I_order_id',
      t,
      t
    );
    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I',
      t,
      t || '_order_form_request_id_fkey'
    );
    EXECUTE format(
      'ALTER TABLE %I DROP CONSTRAINT IF EXISTS fk_%I_order_form_request_id',
      t,
      t
    );

    uq_name := 'uq_' || t || '_order_id';

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = t
        AND column_name = 'order_id'
        AND udt_name <> 'uuid'
    ) THEN
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, uq_name);
      EXECUTE format('ALTER TABLE %I DROP COLUMN order_id', t);
      EXECUTE format(
        'ALTER TABLE %I ADD COLUMN order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE',
        t
      );
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (order_id)', t, uq_name);
    END IF;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = t
        AND column_name = 'lead_id'
        AND udt_name <> 'uuid'
    ) THEN
      EXECUTE format('ALTER TABLE %I DROP COLUMN lead_id', t);
      EXECUTE format(
        'ALTER TABLE %I ADD COLUMN lead_id UUID REFERENCES leads(id) ON DELETE SET NULL',
        t
      );
    END IF;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = t
        AND column_name = 'order_form_request_id'
        AND udt_name <> 'uuid'
    ) THEN
      EXECUTE format('ALTER TABLE %I DROP COLUMN order_form_request_id', t);
      EXECUTE format(
        'ALTER TABLE %I ADD COLUMN order_form_request_id UUID REFERENCES order_form_requests(id) ON DELETE SET NULL',
        t
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = format('public.%I', t)::regclass
        AND c.contype = 'f'
        AND pg_get_constraintdef(c.oid) LIKE '%REFERENCES orders(id)%'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT fk_%I_order_id FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE',
        t,
        t
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = format('public.%I', t)::regclass
        AND c.contype = 'f'
        AND pg_get_constraintdef(c.oid) LIKE '%REFERENCES leads(id)%'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT fk_%I_lead_id FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL',
        t,
        t
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      WHERE c.conrelid = format('public.%I', t)::regclass
        AND c.contype = 'f'
        AND pg_get_constraintdef(c.oid) LIKE '%REFERENCES order_form_requests(id)%'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT fk_%I_order_form_request_id FOREIGN KEY (order_form_request_id) REFERENCES order_form_requests(id) ON DELETE SET NULL',
        t,
        t
      );
    END IF;

    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_%I_lead_id ON %I(lead_id)',
      t,
      t
    );
  END LOOP;
END $$;
