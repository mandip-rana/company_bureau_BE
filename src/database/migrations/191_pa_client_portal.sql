-- PA Client Portal: actor layer on existing Lead → Order pipeline.
-- All extensions are nullable; existing rows and flows are unchanged.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'pa_client_document_type_enum'
  ) THEN
    CREATE TYPE pa_client_document_type_enum AS ENUM ('onboarding_form', 'reliance_letter');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'pa_client_document_status_enum'
  ) THEN
    CREATE TYPE pa_client_document_status_enum AS ENUM (
      'pending',
      'submitted',
      'under_review',
      'approved',
      'rejected'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS pa_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_code VARCHAR(20) NOT NULL UNIQUE,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  firm_name VARCHAR(255) NOT NULL,
  contact_name VARCHAR(255),
  email VARCHAR(255) NOT NULL,
  email_normalized VARCHAR(255) NOT NULL,
  phone VARCHAR(50),
  password_hash TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'active',
  is_active BOOLEAN NOT NULL DEFAULT true,
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  login_sent_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pa_clients_email_normalized_unique UNIQUE (email_normalized)
);

CREATE INDEX IF NOT EXISTS idx_pa_clients_lead_id ON pa_clients(lead_id);
CREATE INDEX IF NOT EXISTS idx_pa_clients_client_id ON pa_clients(client_id);
CREATE INDEX IF NOT EXISTS idx_pa_clients_email_normalized ON pa_clients(email_normalized);

CREATE TABLE IF NOT EXISTS pa_client_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID NOT NULL REFERENCES pa_clients(id) ON DELETE CASCADE,
  document_type pa_client_document_type_enum NOT NULL,
  status pa_client_document_status_enum NOT NULL DEFAULT 'pending',
  order_form_request_id UUID REFERENCES order_form_requests(id) ON DELETE SET NULL,
  order_form_submission_id UUID REFERENCES order_form_submissions(id) ON DELETE SET NULL,
  sent_reliance_letter_id UUID,
  file_url TEXT,
  file_name VARCHAR(500),
  submitted_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  reviewed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  review_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pa_client_documents_type_unique UNIQUE (pa_client_id, document_type)
);

CREATE INDEX IF NOT EXISTS idx_pa_client_documents_pa_client_id ON pa_client_documents(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_client_documents_status ON pa_client_documents(status);

CREATE TABLE IF NOT EXISTS pa_managed_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID NOT NULL REFERENCES pa_clients(id) ON DELETE CASCADE,
  display_name VARCHAR(255) NOT NULL,
  company_name VARCHAR(255),
  email VARCHAR(255),
  phone VARCHAR(50),
  order_form_submission_id UUID REFERENCES order_form_submissions(id) ON DELETE SET NULL,
  meta_json JSONB,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pa_managed_clients_pa_client_id ON pa_managed_clients(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_managed_clients_email ON pa_managed_clients(email);

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL;

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL;

ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL;

ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS request_type VARCHAR(40) NOT NULL DEFAULT 'order_form';

ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS source VARCHAR(30) NOT NULL DEFAULT 'crm';

CREATE INDEX IF NOT EXISTS idx_order_form_requests_pa_client_id ON order_form_requests(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_order_form_requests_request_type ON order_form_requests(request_type);

ALTER TABLE order_form_submissions
  ADD COLUMN IF NOT EXISTS pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL;

ALTER TABLE order_form_submissions
  ADD COLUMN IF NOT EXISTS managed_client_id UUID REFERENCES pa_managed_clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_form_submissions_pa_client_id ON order_form_submissions(pa_client_id);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS managed_client_id UUID REFERENCES pa_managed_clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_pa_client_id ON orders(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_orders_managed_client_id ON orders(managed_client_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'lead_status_enum' AND e.enumlabel = 'Client Login Sent'
  ) THEN
    ALTER TYPE lead_status_enum ADD VALUE 'Client Login Sent';
  END IF;
END $$;

COMMENT ON TABLE pa_clients IS 'PA firm portal login accounts (one per professional advisor organisation).';
COMMENT ON TABLE pa_client_documents IS 'Onboarding form and reliance letter lifecycle for PA portal + CRM review.';
COMMENT ON TABLE pa_managed_clients IS 'End clients/companies managed by a PA firm; not duplicated as CRM client rows.';
COMMENT ON COLUMN order_form_requests.request_type IS 'order_form | onboarding_form';
COMMENT ON COLUMN order_form_requests.source IS 'crm | pa_portal';
