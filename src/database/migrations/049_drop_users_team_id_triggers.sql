-- Fix: column "department_id" does not exist on signup/login.
-- Drop any trigger on users that references department_id (e.g. from an older schema or external script).
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.tgname AS trigger_name, c.relname AS table_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relname = 'users'
      AND NOT t.tgisinternal
      AND pg_get_triggerdef(t.oid) LIKE '%department_id%'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON users', r.trigger_name);
  END LOOP;
END $$;
