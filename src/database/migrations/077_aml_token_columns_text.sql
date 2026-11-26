-- Encrypted AML tokens can exceed 512 chars (AES-GCM + base64). Use TEXT.

ALTER TABLE aml_idv_sessions
  ALTER COLUMN access_token TYPE TEXT;

ALTER TABLE aml_assessments
  ALTER COLUMN access_token TYPE TEXT;

ALTER TABLE aml_profiles
  ALTER COLUMN external_client_access_token TYPE TEXT;
