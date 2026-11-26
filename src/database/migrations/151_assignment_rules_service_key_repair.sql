-- Required for assignment rule CRUD and order-form auto-assignment (migration 133 on DBs that skipped it).
-- Safe to run multiple times (IF NOT EXISTS).

ALTER TABLE assignment_rules
  ADD COLUMN IF NOT EXISTS service_key VARCHAR(120);

ALTER TABLE assignment_rules
  ADD COLUMN IF NOT EXISTS service_name VARCHAR(200);

CREATE INDEX IF NOT EXISTS idx_assignment_rules_active_service_key
  ON assignment_rules (service_key, is_active, priority, id)
  WHERE service_key IS NOT NULL;

COMMENT ON COLUMN assignment_rules.service_key IS
  'When set, rule applies to order_services with this service_key. NULL = legacy formation_type-wide rule.';
COMMENT ON COLUMN assignment_rules.service_name IS
  'Display label for service_key (CRM UI); optional.';
