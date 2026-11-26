-- Global tasks entity model:
-- - keep legacy columns (lead_id, followup_type) temporarily
-- - add new columns used by the new/global task creation

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_type VARCHAR(50) NOT NULL DEFAULT 'Follow-up';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS activity_type VARCHAR(50);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS entity_type VARCHAR(20) NOT NULL DEFAULT 'lead';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS entity_id BIGINT;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS order_id BIGINT REFERENCES orders(id) ON DELETE SET NULL;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS is_overdue BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Backfill for existing rows (legacy lead-based tasks)
UPDATE tasks
SET
  entity_type = 'lead',
  entity_id = lead_id,
  activity_type = COALESCE(activity_type, followup_type),
  task_type = COALESCE(task_type, 'Follow-up')
WHERE entity_id IS NULL;

-- Helpful indexes
CREATE INDEX IF NOT EXISTS idx_tasks_entity_type ON tasks(entity_type);
CREATE INDEX IF NOT EXISTS idx_tasks_entity_id ON tasks(entity_id);
CREATE INDEX IF NOT EXISTS idx_tasks_client_id ON tasks(client_id);
CREATE INDEX IF NOT EXISTS idx_tasks_order_id ON tasks(order_id);

