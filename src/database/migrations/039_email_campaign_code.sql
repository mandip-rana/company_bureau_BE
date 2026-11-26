-- Add campaign_code to email_campaigns and backfill existing rows.
DO $$
BEGIN
  IF to_regclass('public.email_campaigns') IS NOT NULL THEN
    ALTER TABLE email_campaigns
      ADD COLUMN IF NOT EXISTS campaign_code VARCHAR(20);

    UPDATE email_campaigns
    SET campaign_code = 'CMP' || LPAD(id::text, 6, '0')
    WHERE campaign_code IS NULL OR campaign_code = '';

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'email_campaigns_campaign_code_key'
    ) THEN
      ALTER TABLE email_campaigns
        ADD CONSTRAINT email_campaigns_campaign_code_key UNIQUE (campaign_code);
    END IF;

    ALTER TABLE email_campaigns
      ALTER COLUMN campaign_code SET NOT NULL;
  END IF;
END $$;

