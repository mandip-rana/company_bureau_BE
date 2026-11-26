-- Add phone_country_code to enquiries to store international dial code (e.g. +353).
ALTER TABLE enquiries
  ADD COLUMN IF NOT EXISTS phone_country_code VARCHAR(10);

-- Backfill existing rows to default Ireland code if null.
UPDATE enquiries
SET phone_country_code = '+353'
WHERE phone_country_code IS NULL;

