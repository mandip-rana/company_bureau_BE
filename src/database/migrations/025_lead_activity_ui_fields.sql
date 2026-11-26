-- Lead Activity Section: fields for UI (call duration, tags: Completed/Auto/Internal/External, stage change values).
-- activities table is used for lead/enquiry activities (entity_type = 'lead', entity_id = lead_id).

ALTER TABLE activities ADD COLUMN IF NOT EXISTS call_duration_minutes INT NULL;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS activity_tag VARCHAR(20) NULL;
-- activity_tag: 'AUTO' (system-generated), 'INTERNAL' (between staff), 'EXTERNAL' (staff & lead/enquiry)
ALTER TABLE activities ADD COLUMN IF NOT EXISTS activity_status VARCHAR(20) NULL;
-- activity_status: 'COMPLETED', 'PENDING' (for tasks/calls; null for notes/stage_update)
ALTER TABLE activities ADD COLUMN IF NOT EXISTS old_value TEXT NULL;
-- e.g. previous stage name for lead_stage_update
ALTER TABLE activities ADD COLUMN IF NOT EXISTS new_value TEXT NULL;
-- e.g. new stage name for lead_stage_update

CREATE INDEX IF NOT EXISTS idx_activities_entity_created
  ON activities (entity_type, entity_id, created_at DESC);

COMMENT ON COLUMN activities.activity_tag IS 'AUTO=system-generated, INTERNAL=between staff, EXTERNAL=staff & lead';
COMMENT ON COLUMN activities.activity_status IS 'COMPLETED or PENDING for tasks/calls';
