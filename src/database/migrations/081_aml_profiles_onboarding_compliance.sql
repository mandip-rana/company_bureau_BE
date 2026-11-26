-- Persist AML onboarding compliance flags and last CRM-sent onboarding package snapshot.

ALTER TABLE aml_profiles
  ADD COLUMN IF NOT EXISTS requires_vif BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requires_lawyer_letter BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS onboarding_email_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_email_mail_body_id BIGINT REFERENCES email_mail_bodies(id),
  ADD COLUMN IF NOT EXISTS last_onboarding_idv_payload JSONB,
  ADD COLUMN IF NOT EXISTS last_onboarding_assessment_url TEXT,
  ADD COLUMN IF NOT EXISTS last_onboarding_vif_url TEXT;

COMMENT ON COLUMN aml_profiles.requires_vif IS 'Order/formation data: VIF needed (e.g. missing director PPSN/IPN/RBO).';
COMMENT ON COLUMN aml_profiles.requires_lawyer_letter IS 'Order/formation data: corporate shareholder threshold suggests lawyer letter.';
COMMENT ON COLUMN aml_profiles.last_onboarding_idv_payload IS 'JSON array of { label, url, externalSessionId } last emailed to client from CRM.';
