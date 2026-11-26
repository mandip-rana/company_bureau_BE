-- Merge teams into departments: migrate data then drop teams table.
-- Departments table must exist (043). Teams exist from 004.

-- 1. Ensure every team name exists in departments (insert missing)
INSERT INTO departments (name, description)
SELECT t.name, NULL
FROM teams t
WHERE NOT EXISTS (
  SELECT 1 FROM departments d WHERE LOWER(TRIM(d.name)) = LOWER(TRIM(t.name))
);

-- 2. Enquiries: add department_id, migrate, drop department_id
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS department_id INT REFERENCES departments(id) ON DELETE SET NULL;
UPDATE enquiries e
SET department_id = (SELECT d.id FROM departments d INNER JOIN teams t ON t.id = e.department_id AND LOWER(TRIM(t.name)) = LOWER(TRIM(d.name)) LIMIT 1)
WHERE e.department_id IS NOT NULL AND e.department_id IS NULL;
ALTER TABLE enquiries DROP CONSTRAINT IF EXISTS enquiries_department_id_fkey;
ALTER TABLE enquiries DROP COLUMN IF EXISTS department_id;
CREATE INDEX IF NOT EXISTS idx_enquiries_department_id ON enquiries(department_id);

-- 3. Tasks: add department_id, migrate, drop department_id
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS department_id INT REFERENCES departments(id) ON DELETE SET NULL;
UPDATE tasks tk
SET department_id = (SELECT d.id FROM departments d INNER JOIN teams t ON t.id = tk.department_id AND LOWER(TRIM(t.name)) = LOWER(TRIM(d.name)) LIMIT 1)
WHERE tk.department_id IS NOT NULL AND tk.department_id IS NULL;
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_department_id_fkey;
ALTER TABLE tasks DROP COLUMN IF EXISTS department_id;
CREATE INDEX IF NOT EXISTS idx_tasks_department_id ON tasks(department_id);

-- 4. Users: if users has department_id, migrate to department_id then drop department_id (045 may have added only department_id)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'department_id'
  ) THEN
    UPDATE users u
    SET department_id = (SELECT d.id FROM departments d INNER JOIN teams t ON t.id = u.department_id AND LOWER(TRIM(t.name)) = LOWER(TRIM(d.name)) LIMIT 1)
    WHERE u.department_id IS NOT NULL AND (u.department_id IS NULL OR u.department_id = 0);
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_department_id_fkey;
    ALTER TABLE users DROP COLUMN IF EXISTS department_id;
  END IF;
END $$;

-- 5. Drop teams table
DROP TABLE IF EXISTS teams;
