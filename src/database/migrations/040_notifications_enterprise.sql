-- Enterprise improvements: type (for UI icons), soft delete (dismiss), dedupe key, supports future cleanup.

-- 1. Notification type: assignment | update | comment | mention | status_update (for UI icons)
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS type VARCHAR(50) NOT NULL DEFAULT 'assignment';

COMMENT ON COLUMN notifications.type IS 'Kind of event: assignment, update, comment, mention, status_update. Drives UI icon.';

-- 2. Soft delete: user can dismiss/remove notification (swipe to remove, cleanup)
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

COMMENT ON COLUMN notifications.deleted_at IS 'Set when user dismisses; list/count exclude these.';

-- 3. Dedupe key: prevent duplicate notifications (e.g. lead reassigned twice quickly)
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS unique_key VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_unique_key
  ON notifications (unique_key) WHERE unique_key IS NOT NULL;

COMMENT ON COLUMN notifications.unique_key IS 'Optional dedupe key, e.g. assignment_lead_123_user_8. Duplicate inserts with same key are ignored.';

-- Index for cleanup job: delete old notifications
CREATE INDEX IF NOT EXISTS idx_notifications_created_at_cleanup
  ON notifications (created_at) WHERE deleted_at IS NULL;
