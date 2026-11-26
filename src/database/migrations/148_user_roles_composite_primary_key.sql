-- user_roles: composite PK supports role assignment (optional repair if missing after UUID migration).

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'user_roles' AND c.contype = 'p'
  ) THEN
    ALTER TABLE user_roles ADD PRIMARY KEY (user_id, role_id);
  END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE NOTICE 'user_roles: could not add PRIMARY KEY (duplicate rows exist)';
END $$;
