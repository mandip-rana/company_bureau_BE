-- Drop legacy enquiries.type column now that service mappings are used instead.
ALTER TABLE enquiries DROP COLUMN IF EXISTS type;

