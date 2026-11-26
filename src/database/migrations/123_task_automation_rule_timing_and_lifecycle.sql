-- Extend task automation rules with creation timing + lifecycle controls.

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS task_create_strategy VARCHAR(20) NOT NULL DEFAULT 'immediate';

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS delay_value INT NULL;

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS delay_unit VARCHAR(20) NULL;

ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS auto_close_on_stage_change BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE task_automation_rules
  DROP CONSTRAINT IF EXISTS chk_task_create_strategy;

ALTER TABLE task_automation_rules
  ADD CONSTRAINT chk_task_create_strategy
  CHECK (task_create_strategy IN ('immediate', 'delayed'));

ALTER TABLE task_automation_rules
  DROP CONSTRAINT IF EXISTS chk_delay_unit;

ALTER TABLE task_automation_rules
  ADD CONSTRAINT chk_delay_unit
  CHECK (
    delay_unit IN ('minutes', 'hours', 'days')
    OR delay_unit IS NULL
  );

COMMENT ON COLUMN task_automation_rules.task_create_strategy IS 'immediate: create at trigger time, delayed: enqueue creation using BullMQ delay.';
COMMENT ON COLUMN task_automation_rules.delay_value IS 'Delay quantity when task_create_strategy=delayed.';
COMMENT ON COLUMN task_automation_rules.delay_unit IS 'Delay unit when task_create_strategy=delayed: minutes/hours/days.';
COMMENT ON COLUMN task_automation_rules.auto_close_on_stage_change IS 'When true, older open auto tasks for this rule and order service are closed when trigger fires again.';
