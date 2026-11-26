-- Optional service identifier for email mail bodies (list filter + metadata)

ALTER TABLE email_mail_bodies
  ADD COLUMN IF NOT EXISTS service_key VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_email_mail_bodies_service_key_active
  ON email_mail_bodies(service_key)
  WHERE is_deleted = false;

-- Existing mail bodies default to company_formation; new rows without service_key stay NULL until set.

UPDATE email_mail_bodies
SET service_key = 'company_formation'
WHERE service_key IS NULL;

