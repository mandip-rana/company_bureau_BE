-- Default visibility for template steps; copied to order_service_stages at service creation.
ALTER TABLE service_stage_template_steps
ADD COLUMN IF NOT EXISTS is_shown BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN service_stage_template_steps.is_shown IS 'Propagated to order_service_stages.is_shown when an order service is instantiated from this template.';
