CREATE TABLE IF NOT EXISTS tasks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  followup_type VARCHAR(50),
  subject VARCHAR(255) NOT NULL,
  description TEXT,
  start_at TIMESTAMP NOT NULL,
  end_at TIMESTAMP,
  department_id INT REFERENCES teams(id),
  assigned_to_user_id INT REFERENCES users(id),
  assigned_by_user_id INT REFERENCES users(id),
  priority VARCHAR(20),
  territory VARCHAR(100),
  status VARCHAR(20) NOT NULL DEFAULT 'TODO',
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  remind_before_minutes INT,
  reminder_scheduled_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tasks_lead_id ON tasks(lead_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON tasks(assigned_to_user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_by ON tasks(assigned_by_user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_start_at ON tasks(start_at);

