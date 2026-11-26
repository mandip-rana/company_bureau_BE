-- Order form links are no longer time-limited by default; expires_at is optional for legacy rows.
ALTER TABLE order_form_requests
ALTER COLUMN expires_at DROP NOT NULL;
