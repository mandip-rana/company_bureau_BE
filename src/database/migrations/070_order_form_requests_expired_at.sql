-- Track when token was marked expired.
ALTER TABLE order_form_requests
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;
