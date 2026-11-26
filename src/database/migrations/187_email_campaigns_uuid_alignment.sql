-- Email campaigns UUID repair after core tables migrated to UUID.
-- Symptom: column "id" is of type uuid but expression is of type bigint (legacy nextval insert).
-- Idempotent: no-op when schema is already aligned.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  users_id_type text;
  groups_id_type text;
  campaigns_id_type text;
  campaigns_group_id_type text;
  campaigns_created_by_type text;
BEGIN
  IF to_regclass('public.email_campaigns') IS NULL THEN
    RAISE NOTICE '187: email_campaigns not found; skipping';
    RETURN;
  END IF;

  SELECT udt_name INTO users_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';

  SELECT udt_name INTO groups_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'email_campaign_groups' AND column_name = 'id';

  SELECT udt_name INTO campaigns_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'email_campaigns' AND column_name = 'id';

  SELECT udt_name INTO campaigns_group_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'email_campaigns' AND column_name = 'group_id';

  SELECT udt_name INTO campaigns_created_by_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'email_campaigns' AND column_name = 'created_by_user_id';

  IF campaigns_id_type = 'uuid' THEN
    ALTER TABLE public.email_campaigns ALTER COLUMN id SET DEFAULT gen_random_uuid();
  END IF;

  IF to_regclass('public.email_campaign_groups') IS NOT NULL THEN
    IF groups_id_type = 'uuid' THEN
      ALTER TABLE public.email_campaign_groups ALTER COLUMN id SET DEFAULT gen_random_uuid();
    END IF;
  END IF;

  IF to_regclass('public.email_campaign_group_entities') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'email_campaign_group_entities'
        AND column_name = 'id'
        AND udt_name = 'uuid'
    ) THEN
      ALTER TABLE public.email_campaign_group_entities ALTER COLUMN id SET DEFAULT gen_random_uuid();
    END IF;
  END IF;

  IF to_regclass('public.email_campaign_logs') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'email_campaign_logs'
        AND column_name = 'id'
        AND udt_name = 'uuid'
    ) THEN
      ALTER TABLE public.email_campaign_logs ALTER COLUMN id SET DEFAULT gen_random_uuid();
    END IF;
  END IF;

  -- email_campaigns.group_id → UUID when groups.id is already UUID
  IF groups_id_type = 'uuid' AND campaigns_group_id_type IS NOT NULL AND campaigns_group_id_type <> 'uuid' THEN
    ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS group_id_uuid UUID;

    UPDATE email_campaigns c
    SET group_id_uuid = g.id
    FROM email_campaign_groups g
    WHERE c.group_id_uuid IS NULL
      AND g.id::text = c.group_id::text;

    DELETE FROM email_campaigns WHERE group_id_uuid IS NULL;

    ALTER TABLE email_campaigns DROP CONSTRAINT IF EXISTS email_campaigns_group_id_fkey;
    ALTER TABLE email_campaign_logs DROP CONSTRAINT IF EXISTS email_campaign_logs_campaign_id_fkey;
    ALTER TABLE email_campaign_process_locks DROP CONSTRAINT IF EXISTS email_campaign_process_locks_campaign_id_fkey;

    ALTER TABLE email_campaigns DROP COLUMN group_id;
    ALTER TABLE email_campaigns RENAME COLUMN group_id_uuid TO group_id;
    ALTER TABLE email_campaigns ALTER COLUMN group_id SET NOT NULL;

    ALTER TABLE email_campaigns
      ADD CONSTRAINT email_campaigns_group_id_fkey
      FOREIGN KEY (group_id) REFERENCES email_campaign_groups(id) ON DELETE RESTRICT;
  END IF;

  -- email_campaigns.created_by_user_id → UUID when users.id is UUID
  IF users_id_type = 'uuid' AND campaigns_created_by_type IS NOT NULL AND campaigns_created_by_type <> 'uuid' THEN
    ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS created_by_user_id_uuid UUID;

    UPDATE email_campaigns c
    SET created_by_user_id_uuid = u.id
    FROM users u
    WHERE c.created_by_user_id_uuid IS NULL
      AND u.id::text = c.created_by_user_id::text;

    DELETE FROM email_campaigns WHERE created_by_user_id_uuid IS NULL;

    ALTER TABLE email_campaigns DROP CONSTRAINT IF EXISTS email_campaigns_created_by_user_id_fkey;

    ALTER TABLE email_campaigns DROP COLUMN created_by_user_id;
    ALTER TABLE email_campaigns RENAME COLUMN created_by_user_id_uuid TO created_by_user_id;
    ALTER TABLE email_campaigns ALTER COLUMN created_by_user_id SET NOT NULL;

    ALTER TABLE email_campaigns
      ADD CONSTRAINT email_campaigns_created_by_user_id_fkey
      FOREIGN KEY (created_by_user_id) REFERENCES users(id);
  END IF;
END $$;
