-- Notifications: when someone (assigned_by) assigns something (lead, task, etc.) to someone (assigned_to),
-- the assigned_to user receives a notification. Recipients only see their own notifications.

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id BIGINT NOT NULL,
  title VARCHAR(500),
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id_is_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_entity ON notifications(entity_type, entity_id);

COMMENT ON TABLE notifications IS 'In-app notifications for assignment events (lead, task, etc.). user_id = recipient (assigned_to).';
COMMENT ON COLUMN notifications.entity_type IS 'E.g. lead, task. Used for deep linking and filtering.';
COMMENT ON COLUMN notifications.entity_id IS 'ID of the lead, task, etc.';
COMMENT ON COLUMN notifications.metadata IS 'Optional extra context: e.g. trip, customer name, status.';
