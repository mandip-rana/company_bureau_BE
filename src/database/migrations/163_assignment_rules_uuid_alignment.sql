-- Align assignment rules + round-robin state to UUID-only ids.
-- This migration intentionally removes legacy integer id behavior.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  rules_id_type text;
  users_id_type text;
  departments_id_type text;
BEGIN
  SELECT data_type
    INTO rules_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'assignment_rules' AND column_name = 'id';

  IF rules_id_type IS DISTINCT FROM 'uuid' THEN
    ALTER TABLE assignment_rules
      ADD COLUMN IF NOT EXISTS id_uuid uuid DEFAULT gen_random_uuid() NOT NULL,
      ADD COLUMN IF NOT EXISTS department_id_uuid uuid,
      ADD COLUMN IF NOT EXISTS assign_user_id_uuid uuid;

    UPDATE assignment_rules
    SET
      id_uuid = CASE
        WHEN id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN id::text::uuid
        ELSE gen_random_uuid()
      END,
      department_id_uuid = CASE
        WHEN department_id IS NULL THEN NULL
        WHEN department_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN department_id::text::uuid
        ELSE NULL
      END,
      assign_user_id_uuid = CASE
        WHEN assign_user_id IS NULL THEN NULL
        WHEN assign_user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN assign_user_id::text::uuid
        ELSE NULL
      END;

    ALTER TABLE assignment_rule_round_robin_state
      ADD COLUMN IF NOT EXISTS rule_id_uuid uuid,
      ADD COLUMN IF NOT EXISTS last_assigned_user_id_uuid uuid;

    UPDATE assignment_rule_round_robin_state rr
    SET
      rule_id_uuid = ar.id_uuid,
      last_assigned_user_id_uuid = CASE
        WHEN rr.last_assigned_user_id IS NULL THEN NULL
        WHEN rr.last_assigned_user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN rr.last_assigned_user_id::text::uuid
        ELSE NULL
      END
    FROM assignment_rules ar
    WHERE rr.rule_id = ar.id;

    DELETE FROM assignment_rule_round_robin_state WHERE rule_id_uuid IS NULL;

    ALTER TABLE assignment_rule_round_robin_state
      DROP CONSTRAINT IF EXISTS assignment_rule_round_robin_state_pkey,
      DROP CONSTRAINT IF EXISTS assignment_rule_round_robin_state_rule_id_fkey,
      DROP CONSTRAINT IF EXISTS assignment_rule_round_robin_state_last_assigned_user_id_fkey;

    ALTER TABLE assignment_rules
      DROP CONSTRAINT IF EXISTS assignment_rules_pkey,
      DROP CONSTRAINT IF EXISTS assignment_rules_department_id_fkey,
      DROP CONSTRAINT IF EXISTS assignment_rules_assign_user_id_fkey;

    ALTER TABLE assignment_rule_round_robin_state
      DROP COLUMN IF EXISTS rule_id,
      DROP COLUMN IF EXISTS last_assigned_user_id;

    ALTER TABLE assignment_rule_round_robin_state
      RENAME COLUMN rule_id_uuid TO rule_id;
    ALTER TABLE assignment_rule_round_robin_state
      RENAME COLUMN last_assigned_user_id_uuid TO last_assigned_user_id;

    ALTER TABLE assignment_rules
      DROP COLUMN IF EXISTS id,
      DROP COLUMN IF EXISTS department_id,
      DROP COLUMN IF EXISTS assign_user_id;

    ALTER TABLE assignment_rules
      RENAME COLUMN id_uuid TO id;
    ALTER TABLE assignment_rules
      RENAME COLUMN department_id_uuid TO department_id;
    ALTER TABLE assignment_rules
      RENAME COLUMN assign_user_id_uuid TO assign_user_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rules_pkey'
  ) THEN
    ALTER TABLE assignment_rules
      ADD CONSTRAINT assignment_rules_pkey PRIMARY KEY (id);
  END IF;

  ALTER TABLE assignment_rule_round_robin_state
    ALTER COLUMN rule_id SET NOT NULL;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rule_round_robin_state_pkey'
  ) THEN
    ALTER TABLE assignment_rule_round_robin_state
      ADD CONSTRAINT assignment_rule_round_robin_state_pkey PRIMARY KEY (rule_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rule_round_robin_state_rule_id_fkey'
  ) THEN
    ALTER TABLE assignment_rule_round_robin_state
      ADD CONSTRAINT assignment_rule_round_robin_state_rule_id_fkey
      FOREIGN KEY (rule_id) REFERENCES assignment_rules(id) ON DELETE CASCADE;
  END IF;

  SELECT data_type
    INTO users_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';

  IF users_id_type = 'uuid' THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rules_assign_user_id_fkey'
    ) THEN
      ALTER TABLE assignment_rules
        ADD CONSTRAINT assignment_rules_assign_user_id_fkey
        FOREIGN KEY (assign_user_id) REFERENCES users(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rule_round_robin_state_last_assigned_user_id_fkey'
    ) THEN
      ALTER TABLE assignment_rule_round_robin_state
        ADD CONSTRAINT assignment_rule_round_robin_state_last_assigned_user_id_fkey
        FOREIGN KEY (last_assigned_user_id) REFERENCES users(id) ON DELETE SET NULL;
    END IF;
  END IF;

  SELECT data_type
    INTO departments_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'departments' AND column_name = 'id';

  IF departments_id_type = 'uuid' THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'assignment_rules_department_id_fkey'
    ) THEN
      ALTER TABLE assignment_rules
        ADD CONSTRAINT assignment_rules_department_id_fkey
        FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL;
    END IF;
  END IF;
END $$;

