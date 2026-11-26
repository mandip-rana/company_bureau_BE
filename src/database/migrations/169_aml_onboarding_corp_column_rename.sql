-- Corporate Shareholder Letter: rename legacy law/lawyer columns to corp naming.
ALTER TABLE client_aml_onboarding_reminders
  RENAME COLUMN flag_law TO flag_corp;

ALTER TABLE aml_profiles
  RENAME COLUMN requires_lawyer_letter TO requires_corporate_shareholder_letter;

COMMENT ON COLUMN aml_profiles.requires_corporate_shareholder_letter IS
  'Order/formation data: corporate shareholder at ≥25% suggests Corporate Shareholder Letter in onboarding email.';
