-- Serialize process-campaign fan-out per campaign (stale locks expire for crash recovery).
CREATE TABLE IF NOT EXISTS email_campaign_process_locks (
  campaign_id INTEGER PRIMARY KEY REFERENCES email_campaigns(id) ON DELETE CASCADE,
  locked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_campaign_process_locks_locked_at ON email_campaign_process_locks(locked_at);
