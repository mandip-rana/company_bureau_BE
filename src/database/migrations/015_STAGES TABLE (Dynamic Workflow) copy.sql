CREATE TABLE order_stages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT REFERENCES orders(id),
  stage_name VARCHAR(100),
  started_at TIMESTAMP,
  completed_at TIMESTAMP
);