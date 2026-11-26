CREATE TABLE incoming_emails (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outlook_message_id VARCHAR(255) UNIQUE,
  subject TEXT,
  from_email VARCHAR(255),
  from_name VARCHAR(255),
  body TEXT,
  body_preview TEXT,
  received_at TIMESTAMP,
  is_processed BOOLEAN DEFAULT false,
  processed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE INDEX idx_incoming_processed ON incoming_emails(is_processed);