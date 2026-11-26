-- Token-less order form submissions: store raw payload, then async lead + same submit pipeline.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_form_unlinked_status_enum') THEN
    CREATE TYPE order_form_unlinked_status_enum AS ENUM (
      'pending',
      'processing',
      'completed',
      'failed',
      'skipped_existing_lead'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS order_form_unlinked (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  raw_payload JSONB NOT NULL,
  meta_json JSONB,
  email VARCHAR(255) NOT NULL,
  email_normalized VARCHAR(255) NOT NULL,
  formation_type VARCHAR(50) NOT NULL DEFAULT 'company',
  form_version VARCHAR(50) NOT NULL DEFAULT 'v1',
  status order_form_unlinked_status_enum NOT NULL DEFAULT 'pending',
  error_message TEXT,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  processing_started_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_form_unlinked_email_normalized
  ON order_form_unlinked(email_normalized);
CREATE INDEX IF NOT EXISTS idx_order_form_unlinked_status
  ON order_form_unlinked(status);
CREATE INDEX IF NOT EXISTS idx_order_form_unlinked_created_at
  ON order_form_unlinked(created_at DESC);
