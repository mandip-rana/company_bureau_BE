-- Add explicit display name for assignment rules.

ALTER TABLE assignment_rules
  ADD COLUMN IF NOT EXISTS assignment_rule_name VARCHAR(255);

UPDATE assignment_rules
SET assignment_rule_name = COALESCE(
  NULLIF(TRIM(assignment_rule_name), ''),
  CONCAT('Rule - ', formation_type, ' - ', assignment_type)
)
WHERE assignment_rule_name IS NULL OR TRIM(assignment_rule_name) = '';

ALTER TABLE assignment_rules
  ALTER COLUMN assignment_rule_name SET NOT NULL;

COMMENT ON COLUMN assignment_rules.assignment_rule_name IS 'Human-readable name for assignment rule.';
