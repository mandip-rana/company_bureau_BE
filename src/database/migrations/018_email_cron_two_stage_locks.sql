-- Lock keys for two-stage email cron: (1) fetch to incoming_emails, (2) incoming to enquiry/lead
INSERT INTO system_settings (key, value, updated_at)
VALUES ('email_fetch_cron_lock', '0', CURRENT_TIMESTAMP)
ON CONFLICT (key) DO NOTHING;

INSERT INTO system_settings (key, value, updated_at)
VALUES ('incoming_to_lead_cron_lock', '0', CURRENT_TIMESTAMP)
ON CONFLICT (key) DO NOTHING;
