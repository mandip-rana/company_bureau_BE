-- Orders module baseline fields for CRM UI cards and lifecycle.
-- Keeps existing order table columns intact.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS order_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS service_type VARCHAR(255),
  ADD COLUMN IF NOT EXISTS team_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS assigned_to_user_id INT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS assigned_to_name VARCHAR(200),
  ADD COLUMN IF NOT EXISTS total_invoice NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'In progress',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'orders_status_check'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT orders_status_check
      CHECK (status IN ('In progress', 'Completed', 'Cancelled'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_code_unique
  ON orders(order_code)
  WHERE order_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_client_id_created_at ON orders(client_id, created_at DESC);
