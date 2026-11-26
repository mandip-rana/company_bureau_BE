-- Order header status: not_started while order-form AML gate is pending
-- (defer_aml_until_first_order_form_edit AND NOT aml_synced_after_first_order_form_revision),
-- but only when workflow-derived status would otherwise be in_progress.

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;

ALTER TABLE orders
  ADD CONSTRAINT orders_status_check
  CHECK (status IN ('not_started', 'in_progress', 'completed', 'cancelled'));

ALTER TABLE orders
  ALTER COLUMN status SET DEFAULT 'not_started';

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

  IF v_defer_aml AND NOT v_aml_synced AND v_status = 'in_progress' THEN
    v_status := 'not_started';
  END IF;

  UPDATE orders
  SET status = v_status, updated_at = NOW()
  WHERE id = p_order_id;
END;
$$;

UPDATE orders o
SET status = 'not_started', updated_at = NOW()
WHERE o.defer_aml_until_first_order_form_edit = true
  AND o.aml_synced_after_first_order_form_revision = false
  AND o.status = 'in_progress';
