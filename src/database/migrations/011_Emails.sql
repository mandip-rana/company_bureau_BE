CREATE TABLE emails (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type VARCHAR(50),
  entity_id BIGINT,
  subject TEXT,
  body TEXT,
  direction VARCHAR(20), -- inbound, outbound
  from_email VARCHAR(255),
  to_email VARCHAR(255),
  outlook_message_id VARCHAR(255),
  sent_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);