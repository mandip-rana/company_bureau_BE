-- Audit trail for commission slab / settings changes.

CREATE TABLE IF NOT EXISTS commission_settings_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_settings_id UUID NOT NULL REFERENCES commission_settings(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'archived',
  changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  old_value JSONB,
  new_value JSONB,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_commission_settings_history_status CHECK (status IN ('applied', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_commission_settings_history_settings_created
  ON commission_settings_history(commission_settings_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commission_settings_history_applied
  ON commission_settings_history(commission_settings_id)
  WHERE status = 'applied';

COMMENT ON TABLE commission_settings_history IS
  'Immutable audit log of commission slab configuration changes.';
