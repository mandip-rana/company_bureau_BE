-- Per-mailbox HTML email signature (TinyMCE / Outlook compose).

ALTER TABLE outlook_mailboxes
  ADD COLUMN IF NOT EXISTS signature_html TEXT,
  ADD COLUMN IF NOT EXISTS signature_updated_at TIMESTAMPTZ;

COMMENT ON COLUMN outlook_mailboxes.signature_html IS
  'HTML email signature for this connected Outlook mailbox (user-edited via CRM).';
