-- Human-readable order codes (ORD-72476) independent of UUID primary key on orders.id.

CREATE SEQUENCE IF NOT EXISTS orders_order_code_seq;

DO $$
DECLARE
  v_max bigint := 0;
  v_n bigint;
BEGIN
  SELECT COALESCE(MAX(m[1]::bigint), 0)
  INTO v_max
  FROM orders o,
       LATERAL regexp_match(o.order_code, '^ORD-([0-9]+)$') AS m
  WHERE o.order_code IS NOT NULL;

  IF v_max > 0 THEN
    PERFORM setval('orders_order_code_seq', v_max, true);
  END IF;
END $$;

COMMENT ON SEQUENCE orders_order_code_seq IS
  'Next display number for orders.order_code (ORD-{n}); orders.id remains UUID.';
