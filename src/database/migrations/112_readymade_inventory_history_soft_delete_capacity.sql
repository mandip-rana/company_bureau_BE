-- Readymade inventory: soft delete, company number uniqueness, assignment audit trail,
-- and DB-level enforcement of shelf director capacity (complements app + row locks).

ALTER TABLE readymade_company_inventory
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_readymade_company_inventory_not_deleted
  ON readymade_company_inventory(is_deleted)
  WHERE is_deleted = FALSE;

-- Case-insensitive unique CRO number among active (non-deleted) rows; allows NULL / blanks.
CREATE UNIQUE INDEX IF NOT EXISTS uq_readymade_inventory_company_number_active
  ON readymade_company_inventory (UPPER(TRIM(company_number)))
  WHERE company_number IS NOT NULL
    AND TRIM(company_number) <> ''
    AND is_deleted = FALSE;

CREATE TABLE IF NOT EXISTS readymade_director_assignment_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_inventory_id BIGINT NOT NULL REFERENCES readymade_company_inventory(id) ON DELETE CASCADE,
  action VARCHAR(50) NOT NULL,
  director_id_before BIGINT REFERENCES shelf_directors(id) ON DELETE SET NULL,
  director_id_after BIGINT REFERENCES shelf_directors(id) ON DELETE SET NULL,
  company_status_before VARCHAR(40),
  company_status_after VARCHAR(40),
  performed_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_readymade_dir_hist_company ON readymade_director_assignment_history(company_inventory_id);
CREATE INDEX IF NOT EXISTS idx_readymade_dir_hist_created ON readymade_director_assignment_history(created_at DESC);

COMMENT ON TABLE readymade_director_assignment_history IS 'Audit trail for readymade inventory director/status changes; written by CRM API.';
COMMENT ON COLUMN readymade_company_inventory.is_deleted IS 'Soft delete: excluded from slot counts, lists, and company_number uniqueness when true.';

-- RESERVED, AVAILABLE, AWAITING_INCORPORATION: all consume a slot when director_id is set; SOLD does not.
CREATE OR REPLACE FUNCTION trg_readymade_inventory_enforce_director_capacity()
RETURNS TRIGGER AS $$
DECLARE
  peer_count int;
  cap int;
  consumes boolean;
BEGIN
  consumes := NEW.director_id IS NOT NULL
    AND NEW.company_status IS DISTINCT FROM 'SOLD'
    AND NOT COALESCE(NEW.is_deleted, false);

  IF NOT consumes THEN
    RETURN NEW;
  END IF;

  SELECT sd.max_directorships INTO cap
  FROM shelf_directors sd
  WHERE sd.id = NEW.director_id
  FOR UPDATE;

  IF cap IS NULL THEN
    RAISE EXCEPTION 'readymade_inventory_invalid_director:%', NEW.director_id;
  END IF;

  SELECT COUNT(*)::int INTO peer_count
  FROM readymade_company_inventory r
  WHERE r.director_id = NEW.director_id
    AND r.company_status <> 'SOLD'
    AND COALESCE(r.is_deleted, false) = false
    AND r.id IS DISTINCT FROM NEW.id;

  IF peer_count + 1 > cap THEN
    RAISE EXCEPTION 'readymade_inventory_director_capacity_exceeded:%', NEW.director_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS readymade_inventory_director_capacity ON readymade_company_inventory;

CREATE TRIGGER readymade_inventory_director_capacity
  BEFORE INSERT OR UPDATE OF director_id, company_status, is_deleted
  ON readymade_company_inventory
  FOR EACH ROW
  EXECUTE FUNCTION trg_readymade_inventory_enforce_director_capacity();
