-- Role priority: lower number = higher priority. Used when resolving legacy_role for multi-role users.
ALTER TABLE roles ADD COLUMN IF NOT EXISTS priority INT NOT NULL DEFAULT 100;
CREATE INDEX IF NOT EXISTS idx_roles_priority ON roles(priority ASC);
COMMENT ON COLUMN roles.priority IS 'Lower value = higher priority when resolving JWT legacy_role for users with multiple roles';

-- Set SUPER ADMIN to highest priority (1)
UPDATE roles SET priority = 1 WHERE LOWER(TRIM(name)) = 'super admin' AND priority = 100;
