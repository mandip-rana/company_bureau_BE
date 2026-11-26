-- Client Task & Activity timeline (separate from lead `activities` table).

CREATE TABLE IF NOT EXISTS task_activities_client (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  activity_type VARCHAR(50) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  performed_by INT REFERENCES users(id) ON DELETE SET NULL,
  performed_by_display VARCHAR(100),
  is_internal BOOLEAN NOT NULL DEFAULT false,
  activity_tag VARCHAR(20),
  activity_status VARCHAR(20),
  old_value TEXT,
  new_value TEXT,
  call_duration_minutes INT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_task_activities_client_client_created
  ON task_activities_client (client_id, created_at DESC);

COMMENT ON TABLE task_activities_client IS 'Audit/timeline entries for client profile (orders, AML, tasks, etc.)';
