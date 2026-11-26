-- Allow display label override for performed_by (e.g. "System Generated" for auto leads)
ALTER TABLE activities ADD COLUMN IF NOT EXISTS performed_by_display VARCHAR(100) NULL;
COMMENT ON COLUMN activities.performed_by_display IS 'Override for performer display when performed_by is null (e.g. System Generated)';
