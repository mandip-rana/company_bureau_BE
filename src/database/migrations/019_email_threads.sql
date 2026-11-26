-- Email threading: thread grouping by Microsoft Graph conversationId, linked to lead.
-- Backward compatible: no existing columns removed or renamed.

-- New table: one thread per conversation, linked to one lead.
CREATE TABLE IF NOT EXISTS email_threads (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id VARCHAR(255) NOT NULL,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  subject TEXT,
  last_message_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_threads_conversation_id ON email_threads(conversation_id);
CREATE INDEX IF NOT EXISTS idx_email_threads_lead_id ON email_threads(lead_id);
CREATE INDEX IF NOT EXISTS idx_email_threads_last_message_at ON email_threads(last_message_at);

-- Extend incoming_emails: nullable columns only (legacy rows remain valid).
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS thread_id BIGINT REFERENCES email_threads(id) ON DELETE SET NULL;
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS conversation_id VARCHAR(255);
ALTER TABLE incoming_emails ADD COLUMN IF NOT EXISTS direction VARCHAR(20) DEFAULT 'INBOUND';

CREATE INDEX IF NOT EXISTS idx_incoming_emails_thread_id ON incoming_emails(thread_id);
CREATE INDEX IF NOT EXISTS idx_incoming_emails_conversation_id ON incoming_emails(conversation_id);

COMMENT ON COLUMN incoming_emails.thread_id IS 'Nullable for legacy emails; set when thread is created/linked.';
COMMENT ON COLUMN incoming_emails.direction IS 'INBOUND or OUTBOUND';
