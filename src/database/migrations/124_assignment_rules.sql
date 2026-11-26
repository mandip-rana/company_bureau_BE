-- Order-form assignment rules (direct user or round robin by department).

CREATE TABLE IF NOT EXISTS assignment_rules (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  formation_type VARCHAR(50) NOT NULL,
  assignment_type VARCHAR(30) NOT NULL,
  department_id INT REFERENCES departments(id) ON DELETE SET NULL,
  assign_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  conditions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  priority INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_assignment_rules_type CHECK (
    assignment_type IN ('direct_user', 'round_robin')
  ),
  CONSTRAINT chk_assignment_rules_target CHECK (
    (assignment_type = 'direct_user' AND assign_user_id IS NOT NULL)
    OR
    (assignment_type = 'round_robin' AND department_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_assignment_rules_active_form_type
  ON assignment_rules (formation_type, is_active, priority, id);

CREATE TABLE IF NOT EXISTS assignment_rule_round_robin_state (
  rule_id BIGINT PRIMARY KEY REFERENCES assignment_rules(id) ON DELETE CASCADE,
  last_assigned_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE assignment_rules IS 'Rules to assign orders/services after order form submit.';
COMMENT ON COLUMN assignment_rules.conditions_json IS 'Optional rule filter conditions over order-form payload context.';
COMMENT ON TABLE assignment_rule_round_robin_state IS 'Per-rule pointer for round robin rotation.';
