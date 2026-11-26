-- Company Profile (client detail) editable fields from CRM UI.

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS source_website VARCHAR(255),
  ADD COLUMN IF NOT EXISTS company_no VARCHAR(64),
  ADD COLUMN IF NOT EXISTS date_of_incorporation DATE;

COMMENT ON COLUMN clients.source_website IS
  'Marketing / acquisition website for this client (Company Profile: Source Website).';
COMMENT ON COLUMN clients.company_no IS
  'Company registration number shown on client Company Profile (CRO number).';
COMMENT ON COLUMN clients.date_of_incorporation IS
  'Company incorporation date on client Company Profile.';
