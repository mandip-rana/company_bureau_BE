-- system_settings: key-value for cron state and last sync time
CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(255) PRIMARY KEY,
  value TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Ensure incoming_emails has error_message for failed processing
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS error_message TEXT;

-- leads.lead_code for unique lead reference
ALTER TABLE leads ADD COLUMN IF NOT EXISTS lead_code VARCHAR(20) UNIQUE;

-- Seed last_email_sync_time if not exists (use epoch so first run fetches all recent)
INSERT INTO system_settings (key, value, updated_at)
VALUES ('last_email_sync_time', '1970-01-01T00:00:00.000Z', CURRENT_TIMESTAMP)
ON CONFLICT (key) DO NOTHING;

-- Cron lock key (value 0 = unlocked, 1 = locked)
INSERT INTO system_settings (key, value, updated_at)
VALUES ('email_lead_cron_lock', '0', CURRENT_TIMESTAMP)
ON CONFLICT (key) DO NOTHING;
