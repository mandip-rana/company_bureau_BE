-- Link CRM client to tokenised order form requests (existing-client additional orders + Gravity prefill).
ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_form_requests_client_id
  ON order_form_requests(client_id);

COMMENT ON COLUMN order_form_requests.client_id IS
  'When set, order form submit attaches to this CRM client and prefill API returns client details.';
