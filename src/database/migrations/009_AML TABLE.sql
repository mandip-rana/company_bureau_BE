CREATE TABLE aml_profiles (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id),
  aml_hq_id VARCHAR(255),
  identity_verification_required BOOLEAN,
  risk_assessment_completed BOOLEAN,
  status VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);