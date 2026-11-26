-- Scheduled follow-up emails for an order service stage (order workflow, not AML-specific).
-- Content rebuilt at send time from stage_actions.meta + stage_action_documents.

CREATE TABLE IF NOT EXISTS order_service_stage_reminders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  stage_id BIGINT NOT NULL REFERENCES order_service_stages(id) ON DELETE CASCADE,
  stage_action_id BIGINT NOT NULL REFERENCES stage_actions(id) ON DELETE CASCADE,
  reminder_interval_days INT NOT NULL CHECK (reminder_interval_days > 0 AND reminder_interval_days <= 365),
  next_remind_at TIMESTAMPTZ NOT NULL,
  last_reminder_sent_at TIMESTAMPTZ,
  reminder_send_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_order_service_stage_reminders_stage UNIQUE (stage_id)
);

CREATE INDEX IF NOT EXISTS idx_order_service_stage_reminders_due
  ON order_service_stage_reminders (next_remind_at)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_order_service_stage_reminders_order_id
  ON order_service_stage_reminders (order_id);

COMMENT ON TABLE order_service_stage_reminders IS 'Cron-driven reminders for emails sent from a specific order_service_stages row; links to stage_actions for dynamic body + documents.';
