-- PA portal notifications: soft dismiss (align with CRM notifications.deleted_at).
ALTER TABLE pa_notifications
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_pa_notifications_active_list
  ON pa_notifications(pa_client_id, created_at DESC)
  WHERE deleted_at IS NULL;

COMMENT ON COLUMN pa_notifications.deleted_at IS 'Soft dismiss; excluded from list and unread count.';
