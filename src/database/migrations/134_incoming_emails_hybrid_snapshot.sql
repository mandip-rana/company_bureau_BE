-- Hybrid snapshot + Graph reference model for incoming_emails.
-- Safe on test DB: clears legacy full bodies; new sync stores snapshots only.

ALTER TABLE incoming_emails
  ADD COLUMN IF NOT EXISTS body_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS parsed_lead_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS to_emails JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS has_attachments BOOLEAN DEFAULT FALSE;

COMMENT ON COLUMN incoming_emails.body_snapshot IS 'Sanitized plain/HTML snapshot (max ~20KB); CRM fallback when Graph unavailable';
COMMENT ON COLUMN incoming_emails.parsed_lead_snapshot IS 'Structured lead fields extracted at sync/process time; avoids retaining raw HTML';
COMMENT ON COLUMN incoming_emails.body IS 'Deprecated: no longer populated on new sync rows';

-- Fresh start for test environments (production deploy: run during maintenance window).
UPDATE incoming_emails SET body = NULL WHERE body IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_incoming_emails_body_snapshot_search
  ON incoming_emails USING gin (to_tsvector('english', coalesce(subject, '') || ' ' || coalesce(body_preview, '') || ' ' || coalesce(body_snapshot, '')));

CREATE INDEX IF NOT EXISTS idx_incoming_emails_mailbox_received
  ON incoming_emails (mailbox_email, received_at DESC NULLS LAST);

-- Microsoft Graph webhook subscriptions (renewed before expiry).
CREATE TABLE IF NOT EXISTS graph_mail_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_email VARCHAR(255) NOT NULL,
  mailbox_type VARCHAR(50) NOT NULL,
  graph_subscription_id TEXT NOT NULL,
  resource_path TEXT NOT NULL,
  client_state TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_graph_mail_subscriptions_graph_id
  ON graph_mail_subscriptions (graph_subscription_id);

CREATE INDEX IF NOT EXISTS idx_graph_mail_subscriptions_mailbox_active
  ON graph_mail_subscriptions (mailbox_email) WHERE is_active = TRUE;
