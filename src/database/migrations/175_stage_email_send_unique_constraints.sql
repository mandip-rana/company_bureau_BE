-- Stage email-send uses ON CONFLICT on reminder + stage_action link tables (repos also use NOT EXISTS / UPDATE fallbacks).
-- Partial UUID migrations may leave tables without unique constraints (see 158_recurring_services_unique_order_service_id.sql).

-- order_service_stage_reminders: one reminder row per stage
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_service_stage_reminders'::regclass
      AND contype = 'u'
      AND conname = 'uq_order_service_stage_reminders_stage'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'order_service_stage_reminders'
      AND indexname = 'uq_order_service_stage_reminders_stage'
  ) THEN
    DELETE FROM public.order_service_stage_reminders r
    WHERE r.ctid NOT IN (
      SELECT DISTINCT ON (stage_id) ctid
      FROM public.order_service_stage_reminders
      ORDER BY stage_id, updated_at DESC NULLS LAST, id DESC
    );
    CREATE UNIQUE INDEX uq_order_service_stage_reminders_stage
      ON public.order_service_stage_reminders (stage_id);
  END IF;
END $$;

-- stage_action_documents
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stage_action_documents'::regclass
      AND contype = 'u'
      AND conname = 'uq_stage_action_documents_action_document'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'stage_action_documents'
      AND indexname = 'uq_stage_action_documents_action_document'
  ) THEN
    DELETE FROM public.stage_action_documents d
    WHERE d.ctid NOT IN (
      SELECT DISTINCT ON (stage_action_id, document_id) ctid
      FROM public.stage_action_documents
      ORDER BY stage_action_id, document_id, id DESC
    );
    CREATE UNIQUE INDEX uq_stage_action_documents_action_document
      ON public.stage_action_documents (stage_action_id, document_id);
  END IF;
END $$;

-- stage_action_generated_documents
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stage_action_generated_documents'::regclass
      AND contype = 'u'
      AND conname = 'uq_stage_action_generated_documents_action_document'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'stage_action_generated_documents'
      AND indexname = 'uq_stage_action_generated_documents_action_document'
  ) THEN
    DELETE FROM public.stage_action_generated_documents g
    WHERE g.ctid NOT IN (
      SELECT DISTINCT ON (stage_action_id, generated_document_id) ctid
      FROM public.stage_action_generated_documents
      ORDER BY stage_action_id, generated_document_id, id DESC
    );
    CREATE UNIQUE INDEX uq_stage_action_generated_documents_action_document
      ON public.stage_action_generated_documents (stage_action_id, generated_document_id);
  END IF;
END $$;
