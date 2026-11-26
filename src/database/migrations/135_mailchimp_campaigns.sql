-- Mailchimp broadcast history (local CRM copy of each draft/send attempt)

CREATE TABLE IF NOT EXISTS mailchimp_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  subject_line VARCHAR(500) NOT NULL,
  preview_text VARCHAR(500),
  from_name VARCHAR(255) NOT NULL,
  html_body TEXT NOT NULL,
  target_type VARCHAR(50) NOT NULL DEFAULT 'subscribed',
  status VARCHAR(50) NOT NULL DEFAULT 'draft',
  mailchimp_campaign_id VARCHAR(100),
  sent_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT mailchimp_campaigns_status_check
    CHECK (status IN ('draft', 'sending', 'sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_mailchimp_campaigns_created_at
  ON mailchimp_campaigns(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mailchimp_campaigns_status
  ON mailchimp_campaigns(status);

COMMENT ON TABLE mailchimp_campaigns IS 'Local history of Mailchimp broadcasts drafted or sent from the CRM.';
