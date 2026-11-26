-- Additional constraints and thread mailbox_email per updated spec. Backward compatible.

-- 1) incoming_emails: CHECK constraints (only add if not exists)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_mailbox_type') THEN
    ALTER TABLE incoming_emails ADD CONSTRAINT check_mailbox_type
      CHECK (mailbox_type IS NULL OR mailbox_type IN ('PERSONAL','SHARED','SYSTEM'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_entity_type') THEN
    ALTER TABLE incoming_emails ADD CONSTRAINT check_entity_type
      CHECK (entity_type IS NULL OR entity_type IN ('LEAD','CLIENT','ORDER'));
  END IF;
END $$;

-- 2) incoming_emails: unique on (message_graph_id, mailbox_email) for new rows
CREATE UNIQUE INDEX IF NOT EXISTS unique_graph_message
  ON incoming_emails (message_graph_id, mailbox_email)
  WHERE message_graph_id IS NOT NULL AND mailbox_email IS NOT NULL;

-- 3) email_threads: add mailbox_email; thread uniqueness per (conversation_id, mailbox_email, entity_type, entity_id)
-- Drop legacy one-thread-per-conversation unique; add partial for legacy (mailbox_email NULL) and for new (mailbox set)
DROP INDEX IF EXISTS idx_email_threads_conversation_id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_threads_conversation_legacy
  ON email_threads (conversation_id) WHERE mailbox_email IS NULL;
ALTER TABLE email_threads ADD COLUMN IF NOT EXISTS mailbox_email VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS unique_thread_per_entity
  ON email_threads (conversation_id, mailbox_email, entity_type, entity_id)
  WHERE conversation_id IS NOT NULL AND mailbox_email IS NOT NULL AND entity_type IS NOT NULL AND entity_id IS NOT NULL;

-- 4) outlook_mailboxes: SYSTEM must NOT be stored here; only PERSONAL/SHARED
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_outlook_mailbox_type') THEN
    ALTER TABLE outlook_mailboxes ADD CONSTRAINT check_outlook_mailbox_type
      CHECK (mailbox_type IN ('PERSONAL','SHARED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_mailbox_email') THEN
    ALTER TABLE outlook_mailboxes ADD CONSTRAINT unique_mailbox_email UNIQUE (mailbox_email);
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL; -- constraint already exists
END $$;
