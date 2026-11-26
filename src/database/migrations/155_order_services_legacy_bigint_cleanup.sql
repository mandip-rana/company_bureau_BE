-- Cleanup legacy BIGINT columns on public.order_services that break UUID order-form submit.
-- Safe/idempotent for UUID demo DBs.

-- ---------------------------------------------------------------------------
-- 1) Drop legacy BIGINT department_id when UUID team_id exists (app prefers UUID col).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'department_id' AND udt_name IN ('int8', 'int4')
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_services'
      AND column_name = 'team_id' AND udt_name = 'uuid'
  ) THEN
    ALTER TABLE public.order_services DROP CONSTRAINT IF EXISTS order_services_department_id_fkey;
    ALTER TABLE public.order_services DROP COLUMN department_id;
    RAISE NOTICE '155: dropped legacy BIGINT order_services.department_id (using team_id UUID)';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2) order_services.id — remove invalid UUID default on BIGINT id (rare mis-migration).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_udt text;
  v_default text;
BEGIN
  SELECT c.udt_name, c.column_default
  INTO v_udt, v_default
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'order_services' AND c.column_name = 'id';

  IF v_udt IN ('int8', 'int4') AND v_default IS NOT NULL AND v_default ILIKE '%uuid%' THEN
    ALTER TABLE public.order_services ALTER COLUMN id DROP DEFAULT;
    RAISE NOTICE '155: removed UUID default from BIGINT order_services.id — use SERIAL/IDENTITY or migrate id to UUID';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3) order_submission_services.submission_id → UUID (linked submit path).
-- ---------------------------------------------------------------------------
ALTER TABLE public.order_submission_services
  DROP CONSTRAINT IF EXISTS order_submission_services_submission_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'order_submission_services'
      AND column_name = 'submission_id' AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE public.order_submission_services DROP COLUMN submission_id;
    ALTER TABLE public.order_submission_services
      ADD COLUMN submission_id UUID NOT NULL REFERENCES public.order_form_submissions(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_submission_services_submission_id
  ON public.order_submission_services(submission_id);

-- ---------------------------------------------------------------------------
-- 4) Report any remaining integer FK-like columns on order_services.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT column_name, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_services'
      AND udt_name IN ('int8', 'int4')
      AND column_name NOT IN ('template_version')
    ORDER BY column_name
  LOOP
    RAISE NOTICE '155: order_services.% remains %', r.column_name, r.udt_name;
  END LOOP;
END $$;
