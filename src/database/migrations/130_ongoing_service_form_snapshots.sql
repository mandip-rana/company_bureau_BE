-- One snapshot row per ongoing/recurring order_service (standalone or add-on), keyed like formation_*_data to order context.

CREATE TABLE IF NOT EXISTS ongoing_service_form_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  company_name VARCHAR(500),
  company_registration_number VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ongoing_service_form_snapshots_order_service UNIQUE (order_service_id)
);

CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_client_id
  ON ongoing_service_form_snapshots(client_id);
CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_order_id
  ON ongoing_service_form_snapshots(order_id);
CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_service_key
  ON ongoing_service_form_snapshots(service_key);

COMMENT ON TABLE ongoing_service_form_snapshots IS
  'Structured ongoing-service order-form payload per order_services line (parallel to formation_*_data per formation flow).';

CREATE OR REPLACE FUNCTION trg_touch_ongoing_service_form_snapshots_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ongoing_service_form_snapshots_updated_at ON ongoing_service_form_snapshots;
CREATE TRIGGER trg_ongoing_service_form_snapshots_updated_at
BEFORE UPDATE ON ongoing_service_form_snapshots
FOR EACH ROW
EXECUTE FUNCTION trg_touch_ongoing_service_form_snapshots_updated_at();
