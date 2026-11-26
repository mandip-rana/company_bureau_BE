-- Optional workflow target per rule (ongoing / add-on lines); formation_type remains intake label for legacy rules.

ALTER TABLE assignment_rules
  ADD COLUMN IF NOT EXISTS service_key VARCHAR(120);

ALTER TABLE assignment_rules
  ADD COLUMN IF NOT EXISTS service_name VARCHAR(200);

CREATE INDEX IF NOT EXISTS idx_assignment_rules_active_service_key
  ON assignment_rules (service_key, is_active, priority, id)
  WHERE service_key IS NOT NULL;

COMMENT ON COLUMN assignment_rules.service_key IS
  'When set, rule applies to order_services with this service_key (e.g. named_secretary_only). NULL = match order_form_type / formation_type only (legacy).';
COMMENT ON COLUMN assignment_rules.service_name IS
  'Display label for the service_key (CRM UI); optional on create.';
