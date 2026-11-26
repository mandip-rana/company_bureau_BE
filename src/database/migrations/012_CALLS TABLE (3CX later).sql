CREATE TABLE calls (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type VARCHAR(50),
  entity_id BIGINT,
  direction VARCHAR(20),
  phone_number VARCHAR(50),
  duration_seconds INT,
  call_status VARCHAR(50),
  performed_by INT REFERENCES users(id),
  call_time TIMESTAMP
);