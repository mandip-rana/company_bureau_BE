-- When true, assigned_by user gets a notification when the task is marked Completed.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS notify_me BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN tasks.notify_me IS 'When true, assigned_by receives a notification when task status becomes Completed';
