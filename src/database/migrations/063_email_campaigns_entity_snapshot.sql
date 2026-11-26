-- Entity-based email campaigns: snapshot recipients at group creation; logs + BullMQ send pipeline.

CREATE TABLE IF NOT EXISTS email_campaign_groups (
  id SERIAL PRIMARY KEY,
  group_name VARCHAR(255) NOT NULL,
  description TEXT,
  entity_type VARCHAR(50) NOT NULL,
  created_by_user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_campaign_groups_created_by ON email_campaign_groups(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_email_campaign_groups_entity_type ON email_campaign_groups(entity_type);

CREATE TABLE IF NOT EXISTS email_campaign_group_entities (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES email_campaign_groups(id) ON DELETE CASCADE,
  entity_id INTEGER NOT NULL,
  first_name VARCHAR(255),
  last_name VARCHAR(255),
  email VARCHAR(500),
  phone VARCHAR(100),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ec_group_entities_group_id ON email_campaign_group_entities(group_id);

CREATE TABLE IF NOT EXISTS email_campaigns (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES email_campaign_groups(id) ON DELETE RESTRICT,
  template_id INTEGER,
  mailbox_id INTEGER REFERENCES outlook_mailboxes(id),
  status VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
  schedule_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by_user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_email_campaigns_status_schedule ON email_campaigns(status, schedule_at);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_group_id ON email_campaigns(group_id);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_created_by ON email_campaigns(created_by_user_id);

CREATE TABLE IF NOT EXISTS email_campaign_logs (
  id SERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  group_entity_id INTEGER NOT NULL REFERENCES email_campaign_group_entities(id) ON DELETE CASCADE,
  entity_id INTEGER NOT NULL,
  email VARCHAR(500) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'PENDING',
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_email_campaign_logs_campaign_entity UNIQUE (campaign_id, group_entity_id)
);

CREATE INDEX IF NOT EXISTS idx_email_campaign_logs_campaign_status ON email_campaign_logs(campaign_id, status);

INSERT INTO system_settings (key, value, updated_at)
VALUES ('email_campaign_schedule_cron_lock', '0', CURRENT_TIMESTAMP)
ON CONFLICT (key) DO NOTHING;
