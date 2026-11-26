-- Per-order AML compliance decision (staff sets required / not required).
-- Order-form PA AML answers are stored on the order for AML onboarding only (not PA client classification).

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS aml_compliance_required BOOLEAN,
  ADD COLUMN IF NOT EXISTS pa_aml_snapshot_json JSONB,
  ADD COLUMN IF NOT EXISTS aml_compliance_decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS aml_compliance_decided_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_aml_compliance_required
  ON orders (aml_compliance_required)
  WHERE aml_compliance_required IS NOT NULL;

COMMENT ON COLUMN orders.aml_compliance_required IS
  'Staff decision: true = run AML onboarding/profile for this order; false = skip; NULL = pending decision.';
COMMENT ON COLUMN orders.pa_aml_snapshot_json IS
  'Order-form Professional Advisor AML answers (regulated / will provide docs) for AML flow only.';
