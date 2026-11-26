-- Readymade (DAC / shelf company) formation snapshot; workflow uses existing `readymade_formation` template in CRM.

CREATE TABLE IF NOT EXISTS formation_readymade_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  existing_company_name TEXT,
  proposed_new_name TEXT,
  date_of_changes TEXT,
  company_objectives TEXT,
  new_registered_office_address TEXT,
  company_activities TEXT,
  nace_code_update_requested TEXT,
  increase_issued_shares_requested TEXT,
  issued_shares_target TEXT,
  raw_payload_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_readymade_data_order_id UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_formation_readymade_data_lead_id ON formation_readymade_data(lead_id);

COMMENT ON TABLE formation_readymade_data IS 'Readymade DAC / shelf company order snapshot; FK order_id. Extend columns when portal JSON is finalised.';
