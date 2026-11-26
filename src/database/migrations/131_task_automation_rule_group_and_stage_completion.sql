-- Optional grouping of automation rules + policy to advance workflow when all grouped auto-tasks complete.

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS rule_group_key VARCHAR(120),
  ADD COLUMN IF NOT EXISTS stage_completion_policy VARCHAR(80) NOT NULL DEFAULT 'none';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'task_automation_rules_stage_completion_policy_check'
  ) THEN
    ALTER TABLE task_automation_rules
      ADD CONSTRAINT task_automation_rules_stage_completion_policy_check
      CHECK (
        stage_completion_policy IN (
          'none',
          'advance_stage_when_group_tasks_done'
        )
      );
  END IF;
END $$;

COMMENT ON COLUMN task_automation_rules.rule_group_key IS
  'Optional shared key across multiple rules: tasks created from those rules belong to one logical gate (e.g. application lodged checklist).';

COMMENT ON COLUMN task_automation_rules.stage_completion_policy IS
  'none = default; advance_stage_when_group_tasks_done = when the last open auto-task for this group on the active order_service_stage is completed/cancelled, run order applyStageAction advance for that stage.';
