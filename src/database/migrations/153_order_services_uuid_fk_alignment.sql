-- Align order_services FK columns with UUID core tables (orders, users, departments, templates).
-- Fixes: invalid input syntax for type bigint when inserting UUID order_id / template_id on order-form submit.
-- Idempotent. Keeps order_services.id as-is (BIGINT or UUID) — only repairs FK column types.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'id' AND udt_name <> 'uuid'
  ) THEN
    RAISE EXCEPTION 'Migration 153 requires public.orders.id to be UUID (run migration 152 first).';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_services.order_id → UUID
-- ---------------------------------------------------------------------------
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS fk_order_services_current_stage;
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_order_id_fkey;
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS fk_order_services_order_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'order_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP COLUMN order_id;
    ALTER TABLE order_services
      ADD COLUMN order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_services_order_id ON order_services(order_id);

-- ---------------------------------------------------------------------------
-- order_services.template_id → UUID
-- ---------------------------------------------------------------------------
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_template_id_fkey;
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS fk_order_services_template_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'template_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP COLUMN template_id;
    ALTER TABLE order_services
      ADD COLUMN template_id UUID REFERENCES service_stage_templates(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_services_template_id ON order_services(template_id);

-- ---------------------------------------------------------------------------
-- order_services.assigned_to_user_id → UUID
-- ---------------------------------------------------------------------------
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_assigned_to_user_id_fkey;
ALTER TABLE order_services DROP CONSTRAINT IF EXISTS fk_order_services_assigned_to_user_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'assigned_to_user_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP COLUMN assigned_to_user_id;
    ALTER TABLE order_services
      ADD COLUMN assigned_to_user_id UUID REFERENCES users(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_services_assigned_to ON order_services(assigned_to_user_id);

-- ---------------------------------------------------------------------------
-- order_services.department_id (or legacy team_id) → UUID
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'department_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_department_id_fkey;
    ALTER TABLE order_services DROP COLUMN department_id;
    ALTER TABLE order_services
      ADD COLUMN department_id UUID REFERENCES departments(id);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'team_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_team_id_fkey;
    ALTER TABLE order_services DROP COLUMN team_id;
    ALTER TABLE order_services
      ADD COLUMN team_id UUID REFERENCES departments(id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- order_service_stages.stage_template_id → UUID (template step ids)
-- ---------------------------------------------------------------------------
ALTER TABLE order_service_stages DROP CONSTRAINT IF EXISTS order_service_stages_stage_template_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_service_stages'
      AND column_name = 'stage_template_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_service_stages DROP COLUMN stage_template_id;
    ALTER TABLE order_service_stages
      ADD COLUMN stage_template_id UUID REFERENCES service_stage_template_steps(id) ON DELETE SET NULL;
  END IF;
END $$;

-- order_service_stages.completed_by → UUID
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_service_stages'
      AND column_name = 'completed_by' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_service_stages DROP CONSTRAINT IF EXISTS order_service_stages_completed_by_fkey;
    ALTER TABLE order_service_stages DROP COLUMN completed_by;
    ALTER TABLE order_service_stages
      ADD COLUMN completed_by UUID REFERENCES users(id);
  END IF;
END $$;

-- Re-attach current_stage FK if column types still match (best-effort).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'current_stage_instance_id'
  )
  AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_order_services_current_stage'
  ) THEN
    ALTER TABLE order_services
      ADD CONSTRAINT fk_order_services_current_stage
      FOREIGN KEY (current_stage_instance_id) REFERENCES order_service_stages(id) ON DELETE SET NULL;
  END IF;
EXCEPTION
  WHEN others THEN
    RAISE NOTICE 'Skipping fk_order_services_current_stage: %', SQLERRM;
END $$;

COMMENT ON COLUMN order_services.order_id IS 'Parent order (UUID, FK to orders.id).';
COMMENT ON COLUMN order_services.template_id IS 'Workflow template used for this line (UUID).';
