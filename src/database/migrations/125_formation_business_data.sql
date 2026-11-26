-- Business name registration snapshot (formation_type=business, service_key=business_name_registration).

CREATE TABLE IF NOT EXISTS formation_business_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  business_trading_name_type TEXT,
  limited_company_business_name TEXT,
  sole_trader TEXT,
  partnership TEXT,
  client_name TEXT,
  client_email TEXT,
  client_phone TEXT,
  principal_place_of_business TEXT,
  existing_limited_company_name_no TEXT,
  no_of_beneficial_owners INT,
  beneficial_owners_json JSONB,
  no_of_individuals INT,
  individuals_json JSONB,
  additional_services_json JSONB,
  aml_cft_json JSONB,
  pa_aml_status_json JSONB,
  special_instructions TEXT,
  payment_method TEXT,
  raw_payload_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_business_data_order_id UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_formation_business_data_lead_id ON formation_business_data(lead_id);

COMMENT ON TABLE formation_business_data IS 'Business name registration order snapshot from order form payload.';
