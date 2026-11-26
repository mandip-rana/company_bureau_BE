-- Remove legacy_role column from roles now that dynamic roles are used.
ALTER TABLE roles DROP COLUMN IF EXISTS legacy_role;

