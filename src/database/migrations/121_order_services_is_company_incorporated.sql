-- Persist company-incorporated stage outcome on order service rows.
ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS is_company_incorporated BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN order_services.is_company_incorporated IS
  'Reflects whether company_incorporated stage is active/completed for this service.';
