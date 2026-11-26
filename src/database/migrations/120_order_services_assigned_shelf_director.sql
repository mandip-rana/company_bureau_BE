-- Optional shelf director chosen for a readymade/express formation order line (mirrors capacity adjustment pattern in confirm-sold).
ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS assigned_shelf_director_id BIGINT NULL
    REFERENCES shelf_directors(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_services_assigned_shelf_director
  ON order_services(assigned_shelf_director_id)
  WHERE assigned_shelf_director_id IS NOT NULL;

COMMENT ON COLUMN order_services.assigned_shelf_director_id IS
  'Shelf director bound to this order service line; paired with max_directorships +/-1 on assign/release APIs.';
