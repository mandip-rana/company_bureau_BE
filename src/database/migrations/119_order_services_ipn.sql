-- Identified Person Number (IPN) captured on company incorporation order service lines.
ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS ipn VARCHAR(64) NULL;
