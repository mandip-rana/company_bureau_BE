-- Flag set when send-reliance-letter payload includes a non-null reliance_letter_id (after successful send).

ALTER TABLE enquiries
  ADD COLUMN IF NOT EXISTS is_reliance_letter BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN enquiries.is_reliance_letter IS 'True when PA onboarding email included a reliance letter attachment (reliance_letter_id in send-reliance-letter payload).';
