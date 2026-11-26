-- Workflow hardening:
-- 1) transition safety uses template rules, not sequence assumptions
-- 2) order status auto-derivation at DB level
-- 3) template reference/version persisted on order services

ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS template_id BIGINT REFERENCES service_stage_templates(id),
  ADD COLUMN IF NOT EXISTS template_version INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_order_services_template_id ON order_services(template_id);

CREATE OR REPLACE FUNCTION recompute_order_status_from_services(p_order_id BIGINT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_total INT := 0;
  v_active INT := 0;
  v_completed INT := 0;
  v_cancelled INT := 0;
  v_status VARCHAR(30) := 'in_progress';
BEGIN
  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE status = 'active')::INT,
    COUNT(*) FILTER (WHERE status = 'completed')::INT,
    COUNT(*) FILTER (WHERE status = 'cancelled')::INT
  INTO v_total, v_active, v_completed, v_cancelled
  FROM order_services
  WHERE order_id = p_order_id;

  IF v_total > 0 AND v_completed = v_total THEN
    v_status := 'completed';
  ELSIF v_total > 0 AND v_cancelled = v_total THEN
    v_status := 'cancelled';
  ELSIF v_active > 0 THEN
    v_status := 'in_progress';
  ELSE
    v_status := 'in_progress';
  END IF;

  UPDATE orders
  SET status = v_status, updated_at = NOW()
  WHERE id = p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION trg_order_services_recompute_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_id BIGINT;
BEGIN
  v_order_id := COALESCE(NEW.order_id, OLD.order_id);
  PERFORM recompute_order_status_from_services(v_order_id);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS order_services_recompute_order_status_trg ON order_services;
CREATE TRIGGER order_services_recompute_order_status_trg
AFTER INSERT OR UPDATE OF status OR DELETE ON order_services
FOR EACH ROW
EXECUTE FUNCTION trg_order_services_recompute_order_status();
