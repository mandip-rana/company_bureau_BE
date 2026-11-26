-- Priority for tasks created by automation rules (Low, Medium, High, Critical).
ALTER TABLE task_automation_rules
  ADD COLUMN IF NOT EXISTS priority VARCHAR(20) DEFAULT 'Medium';

UPDATE task_automation_rules
SET priority = 'Medium'
WHERE priority IS NULL OR TRIM(priority) = '';
