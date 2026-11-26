-- CLIENT / ORDER email threads use entity_type + entity_id only; lead_id must be nullable.
-- Legacy LEAD threads and threadRepo.create() still populate lead_id when applicable.

ALTER TABLE email_threads ALTER COLUMN lead_id DROP NOT NULL;

COMMENT ON COLUMN email_threads.lead_id IS 'Set for LEAD threads (and legacy rows). NULL when entity_type is CLIENT or ORDER.';
