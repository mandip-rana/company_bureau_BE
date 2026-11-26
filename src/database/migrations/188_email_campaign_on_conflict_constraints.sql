-- Repair unique indexes for email campaign workers (optional; repository no longer requires ON CONFLICT).
-- Idempotent.

DO $$
BEGIN
  IF to_regclass('public.email_campaign_logs') IS NOT NULL THEN
    DELETE FROM email_campaign_logs a
    USING email_campaign_logs b
    WHERE a.campaign_id = b.campaign_id
      AND a.group_entity_id = b.group_entity_id
      AND a.ctid < b.ctid;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_email_campaign_logs_campaign_entity
      ON email_campaign_logs (campaign_id, group_entity_id);
  END IF;

  IF to_regclass('public.email_campaign_process_locks') IS NOT NULL THEN
    DELETE FROM email_campaign_process_locks a
    USING email_campaign_process_locks b
    WHERE a.ctid < b.ctid
      AND a.campaign_id = b.campaign_id;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conrelid = 'public.email_campaign_process_locks'::regclass
        AND contype = 'p'
    ) THEN
      BEGIN
        ALTER TABLE email_campaign_process_locks ADD PRIMARY KEY (campaign_id);
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END;
    END IF;
  END IF;
END $$;
