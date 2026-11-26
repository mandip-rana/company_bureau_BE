-- Client Task & Activity UI: kind, reference line, due/assignee denormalization.

ALTER TABLE task_activities_client
  ADD COLUMN IF NOT EXISTS item_kind VARCHAR(20) NOT NULL DEFAULT 'system';
-- item_kind: 'system' | 'task' (logged rows); merged API also emits tasks from `tasks` table.

ALTER TABLE task_activities_client
  ADD COLUMN IF NOT EXISTS reference_code VARCHAR(64);
-- e.g. 'System', 'TSK-000123', or order code for display

ALTER TABLE task_activities_client
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;

ALTER TABLE task_activities_client
  ADD COLUMN IF NOT EXISTS assigned_to_user_id INT REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE task_activities_client
  ADD COLUMN IF NOT EXISTS task_id BIGINT REFERENCES tasks(id) ON DELETE SET NULL;

COMMENT ON COLUMN task_activities_client.item_kind IS 'system | task';
COMMENT ON COLUMN task_activities_client.reference_code IS 'UI # line: System, task code, etc.';
