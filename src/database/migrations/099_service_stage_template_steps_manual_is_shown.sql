-- Manual updates to service_stage_template_steps.is_shown are supported (plain UPDATE).
-- New order_service_stages rows copy is_shown from the template at creation time; changing the
-- template does not retroactively change existing runtime stage rows unless you UPDATE those separately.
--
-- Examples (run as a privileged DB user):
--   UPDATE service_stage_template_steps SET is_shown = false WHERE id = 5;
--   UPDATE service_stage_template_steps SET is_shown = true
--     WHERE template_id = 1 AND stage_key = 'pack_sent';

COMMENT ON COLUMN service_stage_template_steps.is_shown IS
'When false, new order_service_stages inherit is_shown = false. Change with UPDATE on this table; existing order_service_stages rows are not automatically updated.';

-- Track manual (or app) edits on template steps.
ALTER TABLE service_stage_template_steps
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE service_stage_template_steps SET updated_at = created_at;

CREATE OR REPLACE FUNCTION trg_touch_service_stage_template_steps_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_stage_template_steps_updated_at ON service_stage_template_steps;
CREATE TRIGGER trg_service_stage_template_steps_updated_at
BEFORE UPDATE ON service_stage_template_steps
FOR EACH ROW
EXECUTE FUNCTION trg_touch_service_stage_template_steps_updated_at();
