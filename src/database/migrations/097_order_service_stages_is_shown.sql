-- Visibility flag for runtime stages (FE can hide rows until workflow reveals them).
ALTER TABLE order_service_stages
ADD COLUMN IF NOT EXISTS is_shown BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN order_service_stages.is_shown IS 'When true, stage may appear in UI lists; false hides until business logic sets true.';
