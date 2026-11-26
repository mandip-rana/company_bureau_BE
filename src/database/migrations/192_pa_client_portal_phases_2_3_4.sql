-- PA Client Portal phases 2–4: managed-client orders, ownership, audit, notifications.

ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS managed_client_id UUID REFERENCES pa_managed_clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_form_requests_managed_client_id
  ON order_form_requests(managed_client_id);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS ownership_type VARCHAR(20) NOT NULL DEFAULT 'crm';

CREATE INDEX IF NOT EXISTS idx_orders_ownership_type ON orders(ownership_type);

ALTER TABLE pa_managed_clients
  ADD COLUMN IF NOT EXISTS client_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_pa_managed_clients_client_code
  ON pa_managed_clients(client_code)
  WHERE client_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS pa_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  managed_client_id UUID REFERENCES pa_managed_clients(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  old_value TEXT,
  new_value TEXT,
  performed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  performed_by_pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pa_activity_logs_pa_client_id ON pa_activity_logs(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_activity_logs_managed_client_id ON pa_activity_logs(managed_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_activity_logs_order_id ON pa_activity_logs(order_id);
CREATE INDEX IF NOT EXISTS idx_pa_activity_logs_created_at ON pa_activity_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS pa_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID NOT NULL REFERENCES pa_clients(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  message TEXT,
  type VARCHAR(60) NOT NULL DEFAULT 'info',
  reference_type VARCHAR(60),
  reference_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pa_notifications_pa_client_id ON pa_notifications(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_notifications_is_read ON pa_notifications(pa_client_id, is_read);

COMMENT ON COLUMN orders.ownership_type IS 'crm | pa — who owns the order in portal reporting.';
COMMENT ON COLUMN order_form_requests.managed_client_id IS 'When set, new order is for an existing managed end client.';
