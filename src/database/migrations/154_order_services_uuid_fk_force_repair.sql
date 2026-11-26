-- Optional pre-check before re-running 153_order_services_uuid_fk_alignment.sql.
-- Does NOT apply schema changes itself (avoids psql \\ir dependency).
-- Run 153 after this if columns are still int8/int4.

DO $$
DECLARE
  v_order_id_udt text;
  v_template_udt text;
  v_assigned_udt text;
  v_row_count bigint;
BEGIN
  SELECT udt_name INTO v_order_id_udt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'order_services' AND column_name = 'order_id';

  SELECT udt_name INTO v_template_udt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'order_services' AND column_name = 'template_id';

  SELECT udt_name INTO v_assigned_udt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'order_services' AND column_name = 'assigned_to_user_id';

  SELECT COUNT(*)::bigint INTO v_row_count FROM order_services;

  RAISE NOTICE '154 check: order_services rows=%, order_id=%, template_id=%, assigned_to_user_id=%',
    v_row_count, v_order_id_udt, v_template_udt, v_assigned_udt;

  IF v_order_id_udt = 'uuid' AND (v_template_udt IS NULL OR v_template_udt = 'uuid')
     AND (v_assigned_udt IS NULL OR v_assigned_udt = 'uuid') THEN
    RAISE NOTICE '154: order_services FK columns are UUID — no further action required.';
    RETURN;
  END IF;

  IF v_row_count > 0 THEN
    RAISE EXCEPTION
      '154: order_services has % row(s) and legacy column types. Truncate workflow tables or migrate data before running 153.',
      v_row_count;
  END IF;

  RAISE NOTICE '154: order_services is empty but columns are not UUID — run 153_order_services_uuid_fk_alignment.sql next.';
END $$;
