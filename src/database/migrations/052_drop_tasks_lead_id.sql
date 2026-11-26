-- Legacy note:
-- This migration previously dropped `tasks.lead_id`.
-- To avoid breaking existing functionality while we complete the code migration,
-- we are NOT dropping the column in this step.
--
-- Once you confirm the new global entity model is fully wired in the API/UI,
-- we can update this migration to safely drop `lead_id`.
--
-- For now, keep column but drop the legacy index (optional).
DROP INDEX IF EXISTS idx_tasks_lead_id;

