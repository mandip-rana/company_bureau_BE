CREATE TABLE activities (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type VARCHAR(50), 
  -- enquiry, lead, client, order
  entity_id BIGINT,
  activity_type VARCHAR(50), 
  -- call, email, note, stage_update, system
  title VARCHAR(255),
  description TEXT,
  performed_by INT REFERENCES users(id),
  is_internal BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);