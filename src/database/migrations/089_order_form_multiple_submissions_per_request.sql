-- Allow multiple order_form_submissions and formation_company_data rows per request
-- (initial submit + CRM revisions share the same order_form_request_id).

ALTER TABLE order_form_submissions
  DROP CONSTRAINT IF EXISTS order_form_submissions_order_form_request_id_key;

CREATE INDEX IF NOT EXISTS idx_order_form_submissions_order_form_request_id
  ON order_form_submissions(order_form_request_id);

ALTER TABLE formation_company_data
  DROP CONSTRAINT IF EXISTS formation_company_data_order_form_request_id_key;

CREATE INDEX IF NOT EXISTS idx_formation_company_data_order_form_request_id
  ON formation_company_data(order_form_request_id);
