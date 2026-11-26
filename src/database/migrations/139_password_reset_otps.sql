-- Forgot-password OTP: 6-digit code via SMTP, bcrypt-hashed at rest.
-- One row per user (upsert on send/resend). Apply this migration only once on a fresh DB.

CREATE TABLE IF NOT EXISTS password_reset_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  resend_available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verify_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  purpose VARCHAR(32) NOT NULL DEFAULT 'forgot_password',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_password_reset_otps_user_id UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email
  ON password_reset_otps (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expires_at
  ON password_reset_otps (expires_at);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_locked_until
  ON password_reset_otps (locked_until)
  WHERE locked_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_active_user
  ON password_reset_otps (user_id)
  WHERE used_at IS NULL;

COMMENT ON TABLE password_reset_otps IS
  'Forgot-password OTP storage. One active OTP per user; replaced on send/resend.';

COMMENT ON COLUMN password_reset_otps.otp_hash IS
  'Bcrypt hash of 6-digit OTP (lower salt rounds than user passwords).';

COMMENT ON COLUMN password_reset_otps.expires_at IS
  'OTP invalid after this time.';

COMMENT ON COLUMN password_reset_otps.resend_available_at IS
  'Earliest time a new OTP may be sent (resend cooldown).';

COMMENT ON COLUMN password_reset_otps.verify_attempts IS
  'Failed verify attempts for current OTP; resets on new send.';

COMMENT ON COLUMN password_reset_otps.locked_until IS
  'Verify blocked until this time after too many failed attempts.';

COMMENT ON COLUMN password_reset_otps.used_at IS
  'Set when OTP is verified; prevents replay before password reset completes.';

COMMENT ON COLUMN password_reset_otps.purpose IS
  'Flow identifier, e.g. forgot_password.';
