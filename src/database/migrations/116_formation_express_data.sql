-- Express formation snapshot; workflow uses `express_formation` template in CRM.

CREATE TABLE IF NOT EXISTS formation_express_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  formation_service TEXT,
  company_type_label TEXT,
  is_clg BOOLEAN,
  has_shares BOOLEAN,
  reg_office_choice INT,
  registered_office_provider TEXT,
  registered_office_address TEXT,
  trading_same_as_registered_office TEXT,
  central_admin_same_as_registered_office TEXT,
  share_capital_summary TEXT,
  delivery_summary TEXT,
  special_instructions TEXT,
  heard_about_us TEXT,
  raw_payload_json JSONB,
  first_choice_company_name TEXT,
  second_choice_company_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_express_data_order_id UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_formation_express_data_lead_id ON formation_express_data(lead_id);

COMMENT ON TABLE formation_express_data IS 'Express company formation order snapshot; FK order_id. Portal JSON may evolve.';
