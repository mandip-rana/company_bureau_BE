-- Set default lead_type for new enquiries.
-- Existing rows are not modified.

ALTER TABLE enquiries
  ALTER COLUMN lead_type SET DEFAULT 'Standard Client';
