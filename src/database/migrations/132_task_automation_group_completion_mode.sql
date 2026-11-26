-- How a rule-group decides "no blocking work left" before optional stage auto-advance.

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS group_completion_mode VARCHAR(50) NOT NULL DEFAULT 'all_completed';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'task_automation_rules_group_completion_mode_check'
  ) THEN
    ALTER TABLE task_automation_rules
      ADD CONSTRAINT task_automation_rules_group_completion_mode_check
      CHECK (
        group_completion_mode IN (
          'all_completed',
          'all_closed',
          'any_completed',
          'manual_review'
        )
      );
  END IF;
END $$;

COMMENT ON COLUMN task_automation_rules.group_completion_mode IS
  'all_completed: only COMPLETED counts as done (CANCELLED still blocks). all_closed: COMPLETED or CANCELLED counts as done. any_completed: reserved. manual_review: never auto-advance from task completion hook.';
