-- recurring_services / ongoing_service_form_snapshots upserts use ON CONFLICT (order_service_id).
-- Partial UUID migrations may leave tables without the unique constraint (146 CREATE IF NOT EXISTS skips existing tables).

-- recurring_services
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.recurring_services'::regclass
      AND contype = 'u'
      AND conname = 'uq_recurring_services_order_service'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'recurring_services'
      AND indexname = 'uq_recurring_services_order_service'
  ) THEN
    DELETE FROM public.recurring_services rs
    WHERE rs.ctid NOT IN (
      SELECT DISTINCT ON (order_service_id) ctid
      FROM public.recurring_services
      ORDER BY order_service_id, updated_at DESC NULLS LAST, id DESC
    );
    CREATE UNIQUE INDEX uq_recurring_services_order_service
      ON public.recurring_services(order_service_id);
  END IF;
END $$;

-- ongoing_service_form_snapshots
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ongoing_service_form_snapshots'::regclass
      AND contype = 'u'
      AND conname = 'uq_ongoing_service_form_snapshots_order_service'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'ongoing_service_form_snapshots'
      AND indexname = 'uq_ongoing_service_form_snapshots_order_service'
  ) THEN
    DELETE FROM public.ongoing_service_form_snapshots s
    WHERE s.ctid NOT IN (
      SELECT DISTINCT ON (order_service_id) ctid
      FROM public.ongoing_service_form_snapshots
      ORDER BY order_service_id, updated_at DESC NULLS LAST, id DESC
    );
    CREATE UNIQUE INDEX uq_ongoing_service_form_snapshots_order_service
      ON public.ongoing_service_form_snapshots(order_service_id);
  END IF;
END $$;
