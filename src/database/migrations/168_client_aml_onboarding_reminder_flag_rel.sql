-- Reliance Letter template section toggle for scheduled AML onboarding reminders.
ALTER TABLE client_aml_onboarding_reminders
  ADD COLUMN IF NOT EXISTS flag_rel BOOLEAN NOT NULL DEFAULT false;
