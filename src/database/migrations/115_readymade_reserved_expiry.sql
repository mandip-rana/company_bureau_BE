-- RESERVED readymade inventory rows expire to AVAILABLE after 24 hours unless status changes.
-- `reserved_at` is set/cleared by trigger; a cron job performs the expiry UPDATE + audit rows.

ALTER TABLE readymade_company_inventory
  ADD COLUMN IF NOT EXISTS reserved_at TIMESTAMPTZ;

COMMENT ON COLUMN readymade_company_inventory.reserved_at IS
  'When company_status became RESERVED; NULL if not RESERVED. Used for 24h auto-revert to AVAILABLE.';

CREATE INDEX IF NOT EXISTS idx_readymade_inventory_reserved_expiry
  ON readymade_company_inventory (reserved_at)
  WHERE company_status = 'RESERVED' AND COALESCE(is_deleted, false) = false;

-- Existing RESERVED rows: start TTL from last row update so behaviour is predictable post-deploy.
UPDATE readymade_company_inventory
SET reserved_at = updated_at
WHERE company_status = 'RESERVED'
  AND COALESCE(is_deleted, false) = false
  AND reserved_at IS NULL;

CREATE OR REPLACE FUNCTION trg_readymade_inventory_reserved_at()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.company_status = 'RESERVED' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.reserved_at := NOW();
    ELSIF OLD.company_status IS DISTINCT FROM 'RESERVED' THEN
      NEW.reserved_at := NOW();
    END IF;
  ELSE
    NEW.reserved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS readymade_inventory_reserved_at ON readymade_company_inventory;

CREATE TRIGGER readymade_inventory_reserved_at
  BEFORE INSERT OR UPDATE OF company_status
  ON readymade_company_inventory
  FOR EACH ROW
  EXECUTE FUNCTION trg_readymade_inventory_reserved_at();
