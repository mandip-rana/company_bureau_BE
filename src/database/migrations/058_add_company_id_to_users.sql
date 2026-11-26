-- Add company_id to users for company-scoped template storage and future multi-tenant support.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS company_id INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_users_company_id ON users(company_id);

