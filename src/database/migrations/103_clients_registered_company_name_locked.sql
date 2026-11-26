-- When true, company_name may only be changed via PATCH .../registered-company-name (not order-form revision or generic client PUT).
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS registered_company_name_locked BOOLEAN NOT NULL DEFAULT FALSE;
