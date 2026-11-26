-- Commission module prep: per-product outlay deduction and commission eligibility flag.

ALTER TABLE catalog_services
  ADD COLUMN IF NOT EXISTS outlay NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_commission_eligible BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE catalog_services
  DROP CONSTRAINT IF EXISTS chk_catalog_services_outlay;

ALTER TABLE catalog_services
  ADD CONSTRAINT chk_catalog_services_outlay CHECK (outlay >= 0);

COMMENT ON COLUMN catalog_services.outlay IS
  'Direct product cost deducted before commission (Net = Sale − VAT − Outlay). Default 0.';
COMMENT ON COLUMN catalog_services.is_commission_eligible IS
  'When true, a completed sale of this product counts toward monthly commission units and net sales.';
