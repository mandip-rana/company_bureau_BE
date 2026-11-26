-- PA Client Portal forgot-password OTP (mirrors CRM password_reset_otps for pa_clients).

CREATE TABLE IF NOT EXISTS pa_password_reset_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID NOT NULL REFERENCES pa_clients(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  resend_available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verify_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_pa_password_reset_otps_pa_client_id UNIQUE (pa_client_id)
);

CREATE INDEX IF NOT EXISTS idx_pa_password_reset_otps_email
  ON pa_password_reset_otps (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_pa_password_reset_otps_expires_at
  ON pa_password_reset_otps (expires_at);

CREATE INDEX IF NOT EXISTS idx_pa_password_reset_otps_active_pa_client
  ON pa_password_reset_otps (pa_client_id)
  WHERE used_at IS NULL;

COMMENT ON TABLE pa_password_reset_otps IS
  'PA portal forgot-password OTP storage. One active OTP per pa_client.';
