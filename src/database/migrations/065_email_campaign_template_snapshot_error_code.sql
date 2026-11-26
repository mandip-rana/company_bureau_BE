-- Template snapshot at send/schedule time; structured log errors for ops/debugging.

ALTER TABLE email_campaigns
  ADD COLUMN IF NOT EXISTS template_snapshot JSONB;

ALTER TABLE email_campaign_logs
  ADD COLUMN IF NOT EXISTS error_code VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_email_campaign_logs_error_code ON email_campaign_logs(error_code) WHERE error_code IS NOT NULL;
