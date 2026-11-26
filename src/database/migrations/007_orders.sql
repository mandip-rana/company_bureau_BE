CREATE TABLE orders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id),
  order_type VARCHAR(50), 
  -- standard, branch, express, shelf
  company_type VARCHAR(50), 
  -- LTD, DAC, PLC, ULC, CLG, Branch
  engagement_type VARCHAR(50), 
  -- occasional_transaction, business_relationship
  ppsn_available BOOLEAN,
  eea_director BOOLEAN,
  bond_required BOOLEAN,
  corporate_shareholder BOOLEAN,
  company_object TEXT,
  stage VARCHAR(100),
  stage_updated_at TIMESTAMP,
  is_digital_pack BOOLEAN,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);