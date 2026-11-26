-- Optional VAT inclusion choice per catalog service (with VAT vs without VAT).

ALTER TABLE catalog_services
  ADD COLUMN IF NOT EXISTS is_vat_included BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN catalog_services.is_vat_included IS
  'When true, this service supports VAT and the buyer may select with-VAT or without-VAT pricing.';
