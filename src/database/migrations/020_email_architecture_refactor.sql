-- Email architecture refactor: multi-mailbox, entity assignment, system vs staff, attachments (metadata only).
-- Backward compatible: no existing columns removed.

-- Relax uniqueness for multi-mailbox: drop single-column unique, use partial uniques below
ALTER TABLE incoming_emails DROP CONSTRAINT IF EXISTS incoming_emails_outlook_message_id_key;

-- 1) incoming_emails: new columns for mailbox, system flag, entity assignment
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS mailbox_email VARCHAR(255);
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS mailbox_type VARCHAR(50); -- PERSONAL | SHARED | SYSTEM
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS is_system_generated BOOLEAN DEFAULT FALSE;
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50); -- LEAD | CLIENT | ORDER | NULL
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS entity_id BIGINT NULL;
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS message_graph_id TEXT;

-- Uniqueness: legacy (mailbox_email NULL) = unique outlook_message_id; new = unique (mailbox_email, outlook_message_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_incoming_emails_outlook_id_legacy
  ON incoming_emails(outlook_message_id) WHERE mailbox_email IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_incoming_emails_mailbox_message
  ON incoming_emails(mailbox_email, outlook_message_id)
  WHERE mailbox_email IS NOT NULL AND outlook_message_id IS NOT NULL;

-- 2) email_threads: generic entity (keep lead_id for backward compatibility)
ALTER TABLE email_threads ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50);
ALTER TABLE email_threads ADD COLUMN IF NOT EXISTS entity_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_email_threads_entity ON email_threads(entity_type, entity_id);

-- 3) email_attachments: metadata only, no binary storage
CREATE TABLE IF NOT EXISTS email_attachments (
  id SERIAL PRIMARY KEY,
  email_id BIGINT NOT NULL REFERENCES incoming_emails(id) ON DELETE CASCADE,
  message_graph_id TEXT NOT NULL,
  attachment_graph_id TEXT NOT NULL,
  file_name VARCHAR(500),
  content_type VARCHAR(255),
  size BIGINT,
  is_inline BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_attachments_email_id ON email_attachments(email_id);

-- 4) outlook_mailboxes: multi mailbox support
CREATE TABLE IF NOT EXISTS outlook_mailboxes (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  mailbox_email VARCHAR(255) NOT NULL,
  mailbox_type VARCHAR(50) NOT NULL, -- PERSONAL | SHARED | SYSTEM
  refresh_token TEXT,
  token_expiry TIMESTAMP,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_outlook_mailboxes_email ON outlook_mailboxes(mailbox_email);
CREATE INDEX IF NOT EXISTS idx_outlook_mailboxes_active ON outlook_mailboxes(is_active) WHERE is_active = TRUE;
