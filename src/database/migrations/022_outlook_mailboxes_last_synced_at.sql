-- Per-mailbox last sync time for staff mail fetcher (fetch only new emails).
ALTER TABLE outlook_mailboxes ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMP;
