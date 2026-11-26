-- Fix order_services primary key default (common partial UUID migration break).
-- Symptom: INSERT fails with "invalid input syntax for type bigint: \"<uuid>\"" even when
-- order_id/template_id columns are already UUID (failure is often on id DEFAULT, not listed columns).

DO $$
DECLARE
  v_id_type text;
  v_id_default text;
  v_stages_os_type text;
BEGIN
  SELECT t.typname, pg_get_expr(d.adbin, d.adrelid)
  INTO v_id_type, v_id_default
  FROM pg_class c
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'id' AND NOT a.attisdropped
  JOIN pg_type t ON t.oid = a.atttypid
  LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
  WHERE c.relname = 'order_services'
    AND c.relnamespace = 'public'::regnamespace;

  SELECT t.typname
  INTO v_stages_os_type
  FROM pg_class c
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'order_service_id' AND NOT a.attisdropped
  JOIN pg_type t ON t.oid = a.atttypid
  WHERE c.relname = 'order_service_stages'
    AND c.relnamespace = 'public'::regnamespace;

  RAISE NOTICE '156: order_services.id type=%, default=%, order_service_stages.order_service_id type=%',
    v_id_type, v_id_default, v_stages_os_type;

  -- Broken: BIGINT id with gen_random_uuid() default → every INSERT fails.
  IF v_id_type IN ('int8', 'int4') AND v_id_default IS NOT NULL AND v_id_default ILIKE '%uuid%' THEN
    ALTER TABLE public.order_services ALTER COLUMN id DROP DEFAULT;
    RAISE NOTICE '156: dropped invalid UUID default from BIGINT order_services.id';
  END IF;

  IF v_id_type = 'uuid' THEN
    ALTER TABLE public.order_services ALTER COLUMN id SET DEFAULT gen_random_uuid();
    RETURN;
  END IF;

  -- Child tables already use UUID FK → parent id must be UUID (empty table only).
  IF v_id_type IN ('int8', 'int4') AND v_stages_os_type = 'uuid' THEN
    IF (SELECT COUNT(*)::bigint FROM public.order_services) > 0 THEN
      RAISE EXCEPTION
        '156: order_services.id is still % but order_service_stages.order_service_id is uuid with % existing rows. '
        'Run a data migration to map legacy bigint ids before converting order_services.id to UUID.',
        v_id_type, (SELECT COUNT(*) FROM public.order_services);
    END IF;

    ALTER TABLE public.order_services DROP CONSTRAINT IF EXISTS order_services_pkey CASCADE;
    ALTER TABLE public.order_services ALTER COLUMN id DROP IDENTITY IF EXISTS;
    ALTER TABLE public.order_services ALTER COLUMN id DROP DEFAULT;
    ALTER TABLE public.order_services DROP COLUMN id;
    ALTER TABLE public.order_services
      ADD COLUMN id UUID PRIMARY KEY DEFAULT gen_random_uuid();
    RAISE NOTICE '156: recreated order_services.id as UUID (empty table)';
  END IF;
END $$;
