-- Allow tasks to exist without a lead (global tasks support).
-- lead_id is legacy; primary linkage is now entity_type/entity_id.

ALTER TABLE tasks
  ALTER COLUMN lead_id DROP NOT NULL;

-- Optional: keep index on lead_id for legacy queries; not removing yet.

