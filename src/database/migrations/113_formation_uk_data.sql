-- UK formation snapshot; workflow uses existing `uk_formation` template in CRM.

CREATE TABLE IF NOT EXISTS formation_uk_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  jurisdiction TEXT,
  first_choice_company_name TEXT,
  second_choice_company_name TEXT,
  business_objectives TEXT,
  place_of_activities TEXT,
  place_of_administration TEXT,
  registered_office_address TEXT,
  issued_shares_summary TEXT,
  raw_payload_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_uk_data_order_id UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_formation_uk_data_lead_id ON formation_uk_data(lead_id);

COMMENT ON TABLE formation_uk_data IS 'UK company formation order snapshot; FK order_id. Extend when portal JSON is finalised.';
