-- AML / onboarding segmentation: PA + reliance letter flag, immutable after first conversion from lead or order form.

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS is_reliance_letter BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_aml_identity_locked BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN clients.is_reliance_letter IS 'PA Client: true when lead had reliance letter sent (enquiry.is_reliance_letter). Otherwise false.';
COMMENT ON COLUMN clients.client_aml_identity_locked IS 'When true, client_type and is_reliance_letter are not changed by later lead conversions or order submissions.';
