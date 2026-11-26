-- Composite index for notifications list: user's notifications ordered by created_at, excluding deleted.
-- Speeds up: WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC (and with LIMIT/OFFSET).

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC)
  WHERE deleted_at IS NULL;

COMMENT ON INDEX idx_notifications_user_created IS 'List query: user notifications, non-deleted, by created_at.';
