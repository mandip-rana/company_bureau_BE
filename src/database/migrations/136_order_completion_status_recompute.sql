-- Order completion status (single migration — apply once):
--
-- 1. recompute_order_status_from_services
--    - Only is_active line items count toward order header status
--    - order.status = completed when every active line is completed
--    - order.status = in_progress when any active line is not completed (e.g. new service added)
--    - Preserves AML gate: not_started while defer_aml and not yet synced
--    - Skips UPDATE when derived status unchanged (IS DISTINCT FROM)
--
-- 2. order_services trigger
--    - Recomputes on INSERT, DELETE, and UPDATE OF status or is_active

DROP FUNCTION IF EXISTS recompute_order_status_from_services(BIGINT);

CREATE OR REPLACE FUNCTION recompute_order_status_from_services(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_total INT := 0;
  v_active INT := 0;
  v_completed INT := 0;
  v_cancelled INT := 0;
  v_status VARCHAR(30) := 'in_progress';
  v_aml_synced BOOLEAN := false;
  v_defer_aml BOOLEAN := false;
BEGIN
  SELECT
    COALESCE(o.aml_synced_after_first_order_form_revision, false),
    COALESCE(o.defer_aml_until_first_order_form_edit, false)
  INTO v_aml_synced, v_defer_aml
  FROM orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE status = 'active')::INT,
    COUNT(*) FILTER (WHERE status = 'completed')::INT,
    COUNT(*) FILTER (WHERE status = 'cancelled')::INT
  INTO v_total, v_active, v_completed, v_cancelled
  FROM order_services
  WHERE order_id = p_order_id
    AND is_active = true;

  IF v_total > 0 AND v_completed = v_total THEN
    v_status := 'completed';
  ELSIF v_total > 0 AND v_cancelled = v_total THEN
    v_status := 'cancelled';
  ELSIF v_active > 0 OR v_completed > 0 THEN
    v_status := 'in_progress';
  ELSE
    v_status := 'in_progress';
  END IF;

  IF v_defer_aml AND NOT v_aml_synced AND v_status = 'in_progress' THEN
    v_status := 'not_started';
  END IF;

  UPDATE orders
  SET status = v_status,
      updated_at = NOW()
  WHERE id = p_order_id
    AND status IS DISTINCT FROM v_status;
END;
$$;

COMMENT ON FUNCTION recompute_order_status_from_services(UUID) IS
  'Derives orders.status from active order_services lines; completed when all active lines are completed.';

CREATE OR REPLACE FUNCTION trg_order_services_recompute_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_id UUID;
BEGIN
  v_order_id := COALESCE(NEW.order_id, OLD.order_id);
  PERFORM recompute_order_status_from_services(v_order_id);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS order_services_recompute_order_status_trg ON order_services;
CREATE TRIGGER order_services_recompute_order_status_trg
  AFTER INSERT OR UPDATE OF status, is_active OR DELETE ON order_services
  FOR EACH ROW
  EXECUTE FUNCTION trg_order_services_recompute_order_status();
