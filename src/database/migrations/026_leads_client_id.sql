-- Link lead to an existing client (customer). Multiple leads can be assigned to one client; one lead to at most one client.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_leads_client_id ON leads(client_id);
COMMENT ON COLUMN leads.client_id IS 'Optional: assign this lead to an existing client (customer). One client can have many leads; one lead has at most one client.';
