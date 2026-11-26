-- OAuth upsert and one row per connected mailbox require uniqueness on mailbox_email.
-- Idempotent: safe if 020/021 already applied; repairs envs where the constraint was missing.

CREATE UNIQUE INDEX IF NOT EXISTS idx_outlook_mailboxes_email ON outlook_mailboxes (mailbox_email);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unique_mailbox_email'
  ) THEN
    ALTER TABLE outlook_mailboxes
      ADD CONSTRAINT unique_mailbox_email UNIQUE (mailbox_email);
  END IF;
END $$;
