-- Add campaign_name to email_campaigns and backfill existing rows.
DO $$
BEGIN
  IF to_regclass('public.email_campaigns') IS NOT NULL THEN
    ALTER TABLE email_campaigns
      ADD COLUMN IF NOT EXISTS campaign_name VARCHAR(255);

    UPDATE email_campaigns
    SET campaign_name = COALESCE(NULLIF(campaign_name, ''), campaign_code, 'Campaign ' || id::text)
    WHERE campaign_name IS NULL OR campaign_name = '';
  END IF;
END $$;

