-- When all grouped auto-tasks complete, activate a target workflow stage (e.g. job_completed_mail_scanning).

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS completion_target_stage_key VARCHAR(120);

ALTER TABLE task_automation_rules
  DROP CONSTRAINT IF EXISTS task_automation_rules_stage_completion_policy_check;

ALTER TABLE task_automation_rules
  ADD CONSTRAINT task_automation_rules_stage_completion_policy_check
  CHECK (
    stage_completion_policy IN (
      'none',
      'advance_stage_when_group_tasks_done',
      'activate_target_stage_when_group_tasks_done'
    )
  );

COMMENT ON COLUMN task_automation_rules.completion_target_stage_key IS
  'Optional stage_key to activate when stage_completion_policy=activate_target_stage_when_group_tasks_done. '
  'If null, resolved from service_lodge_* → job_completed_* convention or sole job_completed_* row on the order service.';
