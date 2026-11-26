-- notifications.create uses ON CONFLICT (unique_key) WHERE unique_key IS NOT NULL (migration 040).
-- Partial unique index may be missing on DBs that skipped 040 or recreated notifications without it.

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_unique_key
  ON public.notifications (unique_key)
  WHERE unique_key IS NOT NULL;

COMMENT ON INDEX public.idx_notifications_unique_key IS
  'Dedupe assignment notifications; required for ON CONFLICT (unique_key) WHERE unique_key IS NOT NULL.';
