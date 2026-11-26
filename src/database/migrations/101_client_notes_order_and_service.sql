-- Optional links from client_notes to an order and order line (order_services).
ALTER TABLE client_notes
  ADD COLUMN IF NOT EXISTS order_id BIGINT NULL REFERENCES orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS service_id BIGINT NULL REFERENCES order_services(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_client_notes_order_id ON client_notes(order_id);
CREATE INDEX IF NOT EXISTS idx_client_notes_service_id ON client_notes(service_id);
