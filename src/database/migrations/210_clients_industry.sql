-- Company-level industry (shared by all client contacts/persons for that client).

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS industry VARCHAR(255);

COMMENT ON COLUMN clients.industry IS
  'Company industry label (e.g. IT Services). Inherited by all client_contacts for this client; not stored per contact.';
