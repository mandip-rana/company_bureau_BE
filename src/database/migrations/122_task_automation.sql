-- Task automation: rules table + execution logs; extend tasks with source + rule link + order service/stage scope.

CREATE TABLE IF NOT EXISTS task_automation_rules (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  trigger_type VARCHAR(80) NOT NULL,
  trigger_reference JSONB NOT NULL DEFAULT '{}'::jsonb,
  conditions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  task_template JSONB NOT NULL DEFAULT '{"title":"","description":""}'::jsonb,
  assign_to_logic JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb,
  due_in_days INT NOT NULL DEFAULT 0,
  dedupe_scope VARCHAR(40) NOT NULL DEFAULT 'once_per_order_service',
  task_type_label VARCHAR(50) NOT NULL DEFAULT 'Follow-up',
  activity_type_label VARCHAR(50) NOT NULL DEFAULT 'To-Do',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_task_automation_rules_dedupe_scope CHECK (
    dedupe_scope IN ('once_per_order_service', 'once_per_order', 'none')
  )
);

CREATE INDEX IF NOT EXISTS idx_task_automation_rules_trigger
  ON task_automation_rules (trigger_type, is_active);

COMMENT ON TABLE task_automation_rules IS 'Configurable CRM rules that create tasks on triggers (stage_change, order_submit, ...).';
COMMENT ON COLUMN task_automation_rules.trigger_reference IS 'Optional narrow filters, e.g. {"stageKey":"vif_required","serviceKey":"company_formation"}';
COMMENT ON COLUMN task_automation_rules.conditions_json IS 'Additional AND conditions matched against runtime context (shallow keys).';
COMMENT ON COLUMN task_automation_rules.task_template IS '{"title":"...","description":"..."} with {{placeholders}}.';
COMMENT ON COLUMN task_automation_rules.assign_to_logic IS '{"type":"user","userId":1} | {"type":"none"}';
COMMENT ON COLUMN task_automation_rules.dedupe_scope IS 'Prevent duplicate open tasks: per order line, per order, or allow repeats.';

CREATE TABLE IF NOT EXISTS task_automation_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule_id BIGINT NOT NULL REFERENCES task_automation_rules(id) ON DELETE CASCADE,
  entity_type VARCHAR(40) NOT NULL DEFAULT 'order_service',
  entity_id BIGINT NOT NULL,
  task_id BIGINT REFERENCES tasks(id) ON DELETE SET NULL,
  status VARCHAR(40) NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_automation_logs_rule ON task_automation_logs (rule_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_automation_logs_entity ON task_automation_logs (entity_type, entity_id);

COMMENT ON TABLE task_automation_logs IS 'Audit / idempotency aid for automation runs (created, skipped_duplicate, error, ...).';

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'manual';

UPDATE tasks SET source = 'manual' WHERE source IS NULL;

ALTER TABLE tasks
  DROP CONSTRAINT IF EXISTS chk_tasks_source;

ALTER TABLE tasks
  ADD CONSTRAINT chk_tasks_source CHECK (source IN ('manual', 'auto'));

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS automation_rule_id BIGINT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tasks_automation_rule_id_fkey'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_automation_rule_id_fkey
      FOREIGN KEY (automation_rule_id) REFERENCES task_automation_rules(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS order_service_id BIGINT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tasks_order_service_id_fkey'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_order_service_id_fkey
      FOREIGN KEY (order_service_id) REFERENCES order_services(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS order_service_stage_id BIGINT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tasks_order_service_stage_id_fkey'
  ) THEN
    ALTER TABLE tasks
      ADD CONSTRAINT tasks_order_service_stage_id_fkey
      FOREIGN KEY (order_service_stage_id) REFERENCES order_service_stages(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_source ON tasks (source);
CREATE INDEX IF NOT EXISTS idx_tasks_automation_rule_id ON tasks (automation_rule_id) WHERE automation_rule_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_order_service_id ON tasks (order_service_id) WHERE order_service_id IS NOT NULL;

COMMENT ON COLUMN tasks.source IS 'manual: user-created; auto: created by task_automation_rules.';
COMMENT ON COLUMN tasks.automation_rule_id IS 'When source=auto, the rule that created this task.';
COMMENT ON COLUMN tasks.order_service_id IS 'Optional scope: order service line for order-centric tasks.';
COMMENT ON COLUMN tasks.order_service_stage_id IS 'Optional scope: stage instance when task was triggered from workflow.';
