-- Order Form request/submission tracking for Company Formation phase 1.
-- Keeps existing order_form table untouched.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'order_form_request_status_enum'
  ) THEN
    CREATE TYPE order_form_request_status_enum AS ENUM ('sent', 'submitted', 'expired');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS order_form_requests (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id),
  email VARCHAR(255) NOT NULL,
  formation_type VARCHAR(50) NOT NULL DEFAULT 'company',
  token VARCHAR(128) NOT NULL UNIQUE,
  status order_form_request_status_enum NOT NULL DEFAULT 'sent',
  expires_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  mailbox_id INT,
  subject VARCHAR(500),
  body TEXT,
  created_by_user_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_form_requests_lead_id ON order_form_requests(lead_id);
CREATE INDEX IF NOT EXISTS idx_order_form_requests_status ON order_form_requests(status);
CREATE INDEX IF NOT EXISTS idx_order_form_requests_expires_at ON order_form_requests(expires_at);

CREATE TABLE IF NOT EXISTS order_form_submissions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id),
  order_form_request_id BIGINT NOT NULL UNIQUE REFERENCES order_form_requests(id),
  formation_type VARCHAR(50) NOT NULL DEFAULT 'company',
  meta_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_form_submissions_lead_id ON order_form_submissions(lead_id);

CREATE TABLE IF NOT EXISTS formation_company_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id),
  order_form_request_id BIGINT NOT NULL UNIQUE REFERENCES order_form_requests(id),
  company_type VARCHAR(100),
  directors JSONB,
  shareholders JSONB,
  has_corporate_shareholder BOOLEAN,
  has_eea_director BOOLEAN,
  ppsn_provided BOOLEAN,
  aml_flags JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_formation_company_data_lead_id ON formation_company_data(lead_id);
