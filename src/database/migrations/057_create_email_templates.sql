-- Email Template Settings
-- Supports company-scoped templates (company_id), FE builder JSON (design_json/layout_json), and stored final HTML.

CREATE TABLE IF NOT EXISTS email_templates (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  template_code VARCHAR(20) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  subject VARCHAR(255),

  design_json JSONB NOT NULL,
  layout_json JSONB,
  html TEXT NOT NULL,
  variables JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- NOTE: This project currently does not attach companyId in JWT.
  -- We keep the column for future-proofing; controllers will default to company_id=1.
  company_id INT NOT NULL DEFAULT 1,

  created_by_user_id INT NOT NULL REFERENCES users(id),
  updated_by_user_id INT REFERENCES users(id),
  deleted_by_user_id INT REFERENCES users(id),

  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,

  deleted_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_templates_company_is_deleted_created_at
  ON email_templates(company_id, is_deleted, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_templates_company_is_deleted_updated_at
  ON email_templates(company_id, is_deleted, updated_at DESC);

