-- Align email_threads.lead_id / entity_id and incoming_emails.entity_id with UUID core tables.
-- Fixes: GET /threads/lead/:uuid returns no threads; thread create/link fails after leads/clients/orders UUID migration.

DO $$
DECLARE
  leads_id_type text;
  et_lead_col_type text;
  et_entity_col_type text;
  ie_entity_col_type text;
BEGIN
  SELECT udt_name
    INTO leads_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'leads'
    AND column_name = 'id';

  IF leads_id_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION
      'Migration 178 requires public.leads.id to be UUID. Run core UUID migration for leads first.';
  END IF;

  -- ---------------------------------------------------------------------------
  -- email_threads.lead_id → UUID (nullable FK → leads)
  -- ---------------------------------------------------------------------------
  SELECT udt_name
    INTO et_lead_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'email_threads'
    AND column_name = 'lead_id';

  IF et_lead_col_type IS NOT NULL AND et_lead_col_type <> 'uuid' THEN
    ALTER TABLE email_threads
      ADD COLUMN IF NOT EXISTS lead_id_uuid UUID;

    UPDATE email_threads et
    SET lead_id_uuid = l.id
    FROM leads l
    WHERE et.lead_id_uuid IS NULL
      AND et.lead_id IS NOT NULL
      AND l.id::text = et.lead_id::text;

    ALTER TABLE email_threads
      DROP CONSTRAINT IF EXISTS email_threads_lead_id_fkey,
      DROP CONSTRAINT IF EXISTS fk_email_threads_lead_id;

    ALTER TABLE email_threads DROP COLUMN lead_id;
    ALTER TABLE email_threads RENAME COLUMN lead_id_uuid TO lead_id;

    ALTER TABLE email_threads
      ADD CONSTRAINT fk_email_threads_lead_id
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_email_threads_lead_id ON email_threads(lead_id);

  -- ---------------------------------------------------------------------------
  -- email_threads.entity_id → UUID (polymorphic: LEAD / CLIENT / ORDER)
  -- ---------------------------------------------------------------------------
  SELECT udt_name
    INTO et_entity_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'email_threads'
    AND column_name = 'entity_id';

  IF et_entity_col_type IS NOT NULL AND et_entity_col_type <> 'uuid' THEN
    ALTER TABLE email_threads
      ADD COLUMN IF NOT EXISTS entity_id_uuid UUID;

    UPDATE email_threads et
    SET entity_id_uuid = l.id
    FROM leads l
    WHERE et.entity_id_uuid IS NULL
      AND et.entity_type = 'LEAD'
      AND et.entity_id IS NOT NULL
      AND l.id::text = et.entity_id::text;

    UPDATE email_threads et
    SET entity_id_uuid = c.id
    FROM clients c
    WHERE et.entity_id_uuid IS NULL
      AND et.entity_type = 'CLIENT'
      AND et.entity_id IS NOT NULL
      AND c.id::text = et.entity_id::text;

    UPDATE email_threads et
    SET entity_id_uuid = o.id
    FROM orders o
    WHERE et.entity_id_uuid IS NULL
      AND et.entity_type = 'ORDER'
      AND et.entity_id IS NOT NULL
      AND o.id::text = et.entity_id::text;

    UPDATE email_threads
    SET entity_id_uuid = lead_id
    WHERE entity_id_uuid IS NULL
      AND entity_type = 'LEAD'
      AND lead_id IS NOT NULL;

    ALTER TABLE email_threads DROP COLUMN entity_id;
    ALTER TABLE email_threads RENAME COLUMN entity_id_uuid TO entity_id;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_email_threads_entity ON email_threads(entity_type, entity_id);

  -- ---------------------------------------------------------------------------
  -- incoming_emails.entity_id → UUID (polymorphic assignment on messages)
  -- ---------------------------------------------------------------------------
  SELECT udt_name
    INTO ie_entity_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'incoming_emails'
    AND column_name = 'entity_id';

  IF ie_entity_col_type IS NOT NULL AND ie_entity_col_type <> 'uuid' THEN
    ALTER TABLE incoming_emails
      ADD COLUMN IF NOT EXISTS entity_id_uuid UUID;

    UPDATE incoming_emails ie
    SET entity_id_uuid = l.id
    FROM leads l
    WHERE ie.entity_id_uuid IS NULL
      AND ie.entity_type = 'LEAD'
      AND ie.entity_id IS NOT NULL
      AND l.id::text = ie.entity_id::text;

    UPDATE incoming_emails ie
    SET entity_id_uuid = c.id
    FROM clients c
    WHERE ie.entity_id_uuid IS NULL
      AND ie.entity_type = 'CLIENT'
      AND ie.entity_id IS NOT NULL
      AND c.id::text = ie.entity_id::text;

    UPDATE incoming_emails ie
    SET entity_id_uuid = o.id
    FROM orders o
    WHERE ie.entity_id_uuid IS NULL
      AND ie.entity_type = 'ORDER'
      AND ie.entity_id IS NOT NULL
      AND o.id::text = ie.entity_id::text;

    ALTER TABLE incoming_emails DROP COLUMN entity_id;
    ALTER TABLE incoming_emails RENAME COLUMN entity_id_uuid TO entity_id;
  END IF;

  CREATE INDEX IF NOT EXISTS idx_incoming_emails_entity
    ON incoming_emails(entity_type, entity_id)
    WHERE entity_type IS NOT NULL AND entity_id IS NOT NULL;

  DROP INDEX IF EXISTS unique_thread_per_entity;
  CREATE UNIQUE INDEX IF NOT EXISTS unique_thread_per_entity
    ON email_threads (conversation_id, mailbox_email, entity_type, entity_id)
    WHERE conversation_id IS NOT NULL
      AND mailbox_email IS NOT NULL
      AND entity_type IS NOT NULL
      AND entity_id IS NOT NULL;
END $$;

COMMENT ON COLUMN email_threads.lead_id IS 'LEAD threads: FK to leads.id (UUID). NULL for CLIENT/ORDER-only rows.';
COMMENT ON COLUMN email_threads.entity_id IS 'Assigned entity id (UUID): leads, clients, or orders depending on entity_type.';
