-- One-shot client emails after company incorporation (RBO @ +3 months, first AR @ +6 months).

CREATE TABLE IF NOT EXISTS formation_compliance_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  formation_order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  reminder_type VARCHAR(64) NOT NULL
    CHECK (reminder_type IN ('rbo_filing', 'first_annual_return_filing')),
  incorporation_date DATE NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_compliance_reminder_order_type UNIQUE (order_id, reminder_type)
);

CREATE INDEX IF NOT EXISTS idx_formation_compliance_reminders_due
  ON formation_compliance_reminders (scheduled_at)
  WHERE is_active = true AND sent_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_formation_compliance_reminders_order_id
  ON formation_compliance_reminders (order_id);

COMMENT ON TABLE formation_compliance_reminders IS
  'Scheduled one-shot client emails for RBO and first annual return after formation incorporation.';
