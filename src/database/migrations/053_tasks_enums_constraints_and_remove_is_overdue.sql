-- Enforce strict data consistency for global tasks:
-- 1) Deprecate duplicate meaning by enforcing activity_type canonical values
-- 2) Add CHECK constraint for entity_type/entity_id
-- 3) Introduce enums for task_type/activity_type
-- 4) Remove persisted is_overdue (compute dynamically in code)

-- Ensure entity_type only contains expected values.
UPDATE tasks
SET entity_type = 'lead'
WHERE entity_type IS NULL OR entity_type NOT IN ('lead', 'client');

-- Backfill entity_id for lead-based rows.
UPDATE tasks
SET entity_id = lead_id
WHERE entity_type = 'lead' AND entity_id IS NULL AND lead_id IS NOT NULL;

-- Backfill entity_id for client-based rows.
UPDATE tasks
SET entity_id = client_id
WHERE entity_type = 'client' AND entity_id IS NULL AND client_id IS NOT NULL;

-- Canonicalize activity_type before enum conversion.
-- Source-of-truth is activity_type, but we still normalize from followup_type when needed.
UPDATE tasks
SET activity_type = (
  CASE
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%phone%call%' THEN 'Phone Call'
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%zoom%meeting%' THEN 'Zoom Meeting'
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%zoom%' THEN 'Zoom Meeting'
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%whatsapp%' THEN 'WhatsApp'
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%in%person%' THEN 'In-Person'
    WHEN COALESCE(NULLIF(TRIM(activity_type), ''), NULLIF(TRIM(followup_type), '')) ILIKE '%email%' THEN 'Email'
    ELSE NULL
  END
);

-- Canonicalize task_type before enum conversion.
UPDATE tasks
SET task_type = (
  CASE
    WHEN task_type IS NULL THEN 'Follow-up'
    WHEN lower(TRIM(task_type)) IN ('follow-up', 'follow up', 'followup') THEN 'Follow-up'
    WHEN lower(TRIM(task_type)) = 'call' THEN 'Call'
    WHEN lower(TRIM(task_type)) = 'meeting' THEN 'Meeting'
    WHEN lower(TRIM(task_type)) = 'email' THEN 'Email'
    WHEN lower(TRIM(task_type)) IN ('to-do', 'todo', 'to do') THEN 'To-Do'
    ELSE 'Follow-up'
  END
);

-- Create enum types if missing.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tasks_task_type_enum') THEN
    CREATE TYPE tasks_task_type_enum AS ENUM ('Follow-up', 'Call', 'Meeting', 'Email', 'To-Do');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tasks_activity_type_enum') THEN
    CREATE TYPE tasks_activity_type_enum AS ENUM ('Phone Call', 'Zoom Meeting', 'Email', 'WhatsApp', 'In-Person');
  END IF;
END $$;

-- Apply enum types to columns.
ALTER TABLE tasks
  ALTER COLUMN task_type TYPE tasks_task_type_enum
  USING task_type::text::tasks_task_type_enum;

ALTER TABLE tasks
  ALTER COLUMN activity_type TYPE tasks_activity_type_enum
  USING activity_type::text::tasks_activity_type_enum;

-- Enforce entity_type/entity_id consistency.
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS chk_entity_valid;
ALTER TABLE tasks
  ADD CONSTRAINT chk_entity_valid
  CHECK (
    (entity_type = 'lead' AND entity_id IS NOT NULL)
    OR
    (entity_type = 'client' AND entity_id IS NOT NULL)
  );

-- Remove stored is_overdue; code will compute it dynamically.
ALTER TABLE tasks DROP COLUMN IF EXISTS is_overdue;

