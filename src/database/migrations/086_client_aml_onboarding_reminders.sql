-- Manual AML onboarding email reminders per client + order service (schedule from POST .../onboarding-email/send).

CREATE TABLE client_aml_onboarding_reminders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_service_id BIGINT NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  reminder_interval_days INT NOT NULL CHECK (reminder_interval_days > 0 AND reminder_interval_days <= 365),
  flag_aml BOOLEAN NOT NULL DEFAULT false,
  flag_asm BOOLEAN NOT NULL DEFAULT false,
  flag_vif BOOLEAN NOT NULL DEFAULT false,
  flag_law BOOLEAN NOT NULL DEFAULT false,
  initial_subject TEXT NOT NULL,
  initial_message_body_html TEXT NOT NULL,
  next_remind_at TIMESTAMPTZ NOT NULL,
  last_reminder_sent_at TIMESTAMPTZ,
  reminder_send_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_aml_onb_reminder_client_service UNIQUE (client_id, order_service_id)
);

CREATE INDEX idx_aml_onb_reminders_due
  ON client_aml_onboarding_reminders (next_remind_at)
  WHERE is_active = true;
