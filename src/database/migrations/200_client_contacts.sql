-- Additional persons / contacts per CRM client (shared with PA portal when linked).

CREATE TABLE IF NOT EXISTS client_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  first_name VARCHAR(150) NOT NULL,
  last_name VARCHAR(150),
  email VARCHAR(255),
  phone VARCHAR(50),
  phone_country_code VARCHAR(20) DEFAULT '+353',
  job_title VARCHAR(200),
  notes TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by_pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_contacts_client_id ON client_contacts(client_id);
CREATE INDEX IF NOT EXISTS idx_client_contacts_client_created ON client_contacts(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_contacts_email ON client_contacts(client_id, email);

COMMENT ON TABLE client_contacts IS
  'Person contacts for a CRM client; visible in CRM and PA portal (same rows when PA firm is linked).';
