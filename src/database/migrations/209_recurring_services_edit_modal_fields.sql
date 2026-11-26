-- Recurring services edit modal: entity, billing, compliance, and seal fields.

ALTER TABLE recurring_services
  ADD COLUMN IF NOT EXISTS entity_name VARCHAR(500),
  ADD COLUMN IF NOT EXISTS billing_client_name VARCHAR(500),
  ADD COLUMN IF NOT EXISTS xero_account_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS aml_review_due_date DATE,
  ADD COLUMN IF NOT EXISTS next_annual_return_date DATE,
  ADD COLUMN IF NOT EXISTS company_seal_in_office BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN recurring_services.entity_name IS
  'Operating entity / division name shown on recurring service portfolio (distinct from client company name).';
COMMENT ON COLUMN recurring_services.billing_client_name IS
  'Billing client or company name for invoicing (may differ from CRM client company name).';
COMMENT ON COLUMN recurring_services.xero_account_ref IS
  'Customer / Xero account reference for billing integration.';
COMMENT ON COLUMN recurring_services.aml_review_due_date IS
  'Next AML review due date (staff-editable; overrides computed AML review when set).';
COMMENT ON COLUMN recurring_services.next_annual_return_date IS
  'Next annual return due date for this recurring service entity.';
COMMENT ON COLUMN recurring_services.company_seal_in_office IS
  'Whether the company seal is held in office for this service entity.';
