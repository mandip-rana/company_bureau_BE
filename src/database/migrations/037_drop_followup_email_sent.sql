-- Remove followup_email_sent column from enquiries (column and functionality no longer used).
ALTER TABLE enquiries DROP COLUMN IF EXISTS followup_email_sent;
