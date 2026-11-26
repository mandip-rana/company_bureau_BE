-- Dedupe indexes for incoming_emails (used when ON CONFLICT is available; repos also dedupe in app code).

CREATE UNIQUE INDEX IF NOT EXISTS idx_incoming_emails_outlook_id_legacy
  ON incoming_emails (outlook_message_id)
  WHERE mailbox_email IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS unique_graph_message
  ON incoming_emails (message_graph_id, mailbox_email)
  WHERE message_graph_id IS NOT NULL AND mailbox_email IS NOT NULL;

-- system_settings.key for cron locks
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'system_settings' AND c.contype = 'p'
  ) THEN
    ALTER TABLE system_settings ADD PRIMARY KEY (key);
  END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE NOTICE 'system_settings: could not add PRIMARY KEY (duplicate keys exist)';
END $$;
