-- Order form revisions: soft-hide line items (is_active), AML after first edit only, summary lock when any service completes.

ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

UPDATE order_services SET is_active = true WHERE is_active IS NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS defer_aml_until_first_order_form_edit BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aml_synced_after_first_order_form_revision BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS order_form_summary_locked BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS order_form_revision_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  order_form_submission_id BIGINT REFERENCES order_form_submissions(id) ON DELETE SET NULL,
  revision_number INT NOT NULL,
  is_first_revision BOOLEAN NOT NULL DEFAULT false,
  updated_by_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  meta_json_snapshot JSONB,
  services_snapshot JSONB NOT NULL,
  order_form_summary_locked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_order_form_revision_history_order_revision UNIQUE (order_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_order_form_revision_history_lead_id
  ON order_form_revision_history(lead_id);
CREATE INDEX IF NOT EXISTS idx_order_form_revision_history_order_id
  ON order_form_revision_history(order_id);

-- When any line item reaches completed, lock order form summary edits for that order.
CREATE OR REPLACE FUNCTION trg_lock_order_form_summary_on_service_completed()
RETURNS TRIGGER AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.status = 'completed')
     OR (TG_OP = 'UPDATE' AND NEW.status = 'completed' AND (OLD.status IS DISTINCT FROM NEW.status))
  THEN
    UPDATE orders
    SET order_form_summary_locked = true, updated_at = NOW()
    WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS order_services_lock_order_form_summary_trg ON order_services;
CREATE TRIGGER order_services_lock_order_form_summary_trg
AFTER INSERT OR UPDATE OF status ON order_services
FOR EACH ROW
EXECUTE FUNCTION trg_lock_order_form_summary_on_service_completed();

-- Backfill lock for orders that already have a completed service.
UPDATE orders o
SET order_form_summary_locked = true, updated_at = NOW()
WHERE EXISTS (
  SELECT 1 FROM order_services os
  WHERE os.order_id = o.id AND os.status = 'completed'
)
AND o.order_form_summary_locked = false;
