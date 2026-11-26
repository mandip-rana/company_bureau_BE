-- Email campaign open tracking (tracking pixel → email_campaign_logs.open_status / open_at)

ALTER TABLE email_campaign_logs
  ADD COLUMN IF NOT EXISTS open_status BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS open_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_email_campaign_logs_campaign_open
  ON email_campaign_logs(campaign_id, open_status)
  WHERE open_status = TRUE;
