-- Remove legacy brochure_files FKs on sent_reliance_letter audit columns.
-- brochure_files.id is UUID; legacy BIGINT FKs cause insert failures after UUID migration.
-- Columns remain nullable for audit; email send flow does not depend on these FKs.

ALTER TABLE sent_reliance_letter
  DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_onboarding_form_id,
  DROP CONSTRAINT IF EXISTS fk_sent_reliance_letter_reliance_letter_id;
