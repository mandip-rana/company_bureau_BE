-- Add task_code (unique, e.g. TK000001) to tasks.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_code VARCHAR(20) UNIQUE;

-- Backfill existing rows by id order (TK000001, TK000002, ...).
DO $$
DECLARE
  r RECORD;
  n INT := 0;
BEGIN
  FOR r IN (SELECT id FROM tasks ORDER BY id ASC)
  LOOP
    n := n + 1;
    UPDATE tasks SET task_code = 'TK' || LPAD(n::text, 6, '0') WHERE id = r.id;
  END LOOP;
END $$;

-- Ensure new rows have NOT NULL task_code (application will set before insert).
COMMENT ON COLUMN tasks.task_code IS 'Unique display code e.g. TK000001, TK000002';
