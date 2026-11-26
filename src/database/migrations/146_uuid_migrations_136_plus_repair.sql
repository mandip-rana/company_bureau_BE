-- Repair demo/staging DBs that applied 128–143 with BIGINT/SERIAL ids before UUID core tables.
-- Safe on fresh DBs (no-op or idempotent). Requires orders/clients/users/order_services/aml_profiles.id = UUID.

-- ---------------------------------------------------------------------------
-- 136: order status recompute function (UUID order id)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS recompute_order_status_from_services(BIGINT);

CREATE OR REPLACE FUNCTION recompute_order_status_from_services(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_total INT := 0;
  v_active INT := 0;
  v_completed INT := 0;
  v_cancelled INT := 0;
  v_status VARCHAR(30) := 'in_progress';
  v_aml_synced BOOLEAN := false;
  v_defer_aml BOOLEAN := false;
BEGIN
  SELECT
    COALESCE(o.aml_synced_after_first_order_form_revision, false),
    COALESCE(o.defer_aml_until_first_order_form_edit, false)
  INTO v_aml_synced, v_defer_aml
  FROM orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE status = 'active')::INT,
    COUNT(*) FILTER (WHERE status = 'completed')::INT,
    COUNT(*) FILTER (WHERE status = 'cancelled')::INT
  INTO v_total, v_active, v_completed, v_cancelled
  FROM order_services
  WHERE order_id = p_order_id
    AND is_active = true;

  IF v_total > 0 AND v_completed = v_total THEN
    v_status := 'completed';
  ELSIF v_total > 0 AND v_cancelled = v_total THEN
    v_status := 'cancelled';
  ELSIF v_active > 0 OR v_completed > 0 THEN
    v_status := 'in_progress';
  ELSE
    v_status := 'in_progress';
  END IF;

  IF v_defer_aml AND NOT v_aml_synced AND v_status = 'in_progress' THEN
    v_status := 'not_started';
  END IF;

  UPDATE orders
  SET status = v_status,
      updated_at = NOW()
  WHERE id = p_order_id
    AND status IS DISTINCT FROM v_status;
END;
$$;

COMMENT ON FUNCTION recompute_order_status_from_services(UUID) IS
  'Derives orders.status from active order_services lines; completed when all active lines are completed.';

-- ---------------------------------------------------------------------------
-- 139: password_reset_otps → UUID (recreate if legacy BIGINT schema)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'password_reset_otps'
      AND column_name = 'id'
      AND data_type = 'bigint'
  ) THEN
    DROP TABLE password_reset_otps;
  END IF;
END $$;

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

-- ---------------------------------------------------------------------------
-- 143: order_services.triggered_by_order_service_id → UUID
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_services'
      AND column_name = 'triggered_by_order_service_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE order_services DROP CONSTRAINT IF EXISTS order_services_triggered_by_order_service_id_fkey;
    ALTER TABLE order_services DROP COLUMN triggered_by_order_service_id;
    ALTER TABLE order_services
      ADD COLUMN triggered_by_order_service_id UUID REFERENCES order_services(id) ON DELETE SET NULL;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'order_services'
      AND column_name = 'triggered_by_order_service_id'
  ) THEN
    ALTER TABLE order_services
      ADD COLUMN triggered_by_order_service_id UUID REFERENCES order_services(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 143: aml_compliance_fee_rules / order_service_provisions → UUID
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'aml_compliance_fee_rules'
      AND column_name = 'id'
      AND data_type = 'bigint'
  ) THEN
    DROP TABLE IF EXISTS order_service_provisions CASCADE;
    DROP TABLE IF EXISTS aml_compliance_fee_rules CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS aml_compliance_fee_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  risk_band VARCHAR(40) NOT NULL,
  service_key VARCHAR(120) NOT NULL DEFAULT 'compliance_fee',
  amount NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'EUR',
  requires_aml_profile_status VARCHAR(40) NOT NULL DEFAULT 'completed',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT aml_compliance_fee_rules_risk_band_check
    CHECK (risk_band IN ('high', 'medium', 'low'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_aml_compliance_fee_rules_active_band
  ON aml_compliance_fee_rules(risk_band)
  WHERE is_active = true;

CREATE TABLE IF NOT EXISTS order_service_provisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL DEFAULT 'compliance_fee',
  provision_source VARCHAR(40) NOT NULL DEFAULT 'aml_risk_auto',
  aml_profile_id UUID REFERENCES aml_profiles(id) ON DELETE SET NULL,
  risk_band VARCHAR(40),
  risk_level VARCHAR(80),
  risk_score NUMERIC(12, 2),
  fee_amount NUMERIC(12, 2),
  fee_rule_id UUID REFERENCES aml_compliance_fee_rules(id) ON DELETE SET NULL,
  triggered_by_order_service_id UUID REFERENCES order_services(id) ON DELETE SET NULL,
  order_service_id UUID REFERENCES order_services(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'created',
  skip_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_service_provisions_status_check
    CHECK (status IN ('created', 'skipped', 'failed')),
  CONSTRAINT order_service_provisions_source_check
    CHECK (provision_source IN ('aml_risk_auto', 'manual'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_service_provisions_order_key_source
  ON order_service_provisions(order_id, service_key, provision_source);

CREATE INDEX IF NOT EXISTS idx_order_service_provisions_client_id
  ON order_service_provisions(client_id);

INSERT INTO aml_compliance_fee_rules (risk_band, service_key, amount, currency, is_active)
SELECT 'high', 'compliance_fee', 150.00, 'EUR', true
WHERE NOT EXISTS (
  SELECT 1 FROM aml_compliance_fee_rules WHERE risk_band = 'high' AND is_active = true
);

-- ---------------------------------------------------------------------------
-- 128: orders.parent_order_id → UUID
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'orders'
      AND column_name = 'parent_order_id'
      AND udt_name <> 'uuid'
  ) THEN
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_parent_order_id_fkey;
    ALTER TABLE orders DROP COLUMN parent_order_id;
    ALTER TABLE orders
      ADD COLUMN parent_order_id UUID REFERENCES orders(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_orders_parent_order_id ON orders(parent_order_id)
      WHERE parent_order_id IS NOT NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 128/130/134: recreate satellite tables if legacy integer PKs (data loss on repair only)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'recurring_services'
      AND column_name = 'id'
      AND data_type = 'bigint'
  ) THEN
    DROP TABLE IF EXISTS recurring_services CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS recurring_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  status VARCHAR(40) NOT NULL DEFAULT 'pending_setup',
  rs_display_name VARCHAR(500),
  product_code VARCHAR(120),
  billing_cycle VARCHAR(40),
  service_commenced_at DATE,
  last_billed_at DATE,
  next_billing_at DATE,
  unit_price NUMERIC(12, 2),
  currency VARCHAR(10) NOT NULL DEFAULT 'EUR',
  account_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  account_manager_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  aml_risk_score VARCHAR(40),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recurring_services_status_check
    CHECK (status IN ('pending_setup', 'active', 'cancelled')),
  CONSTRAINT uq_recurring_services_order_service UNIQUE (order_service_id)
);

CREATE INDEX IF NOT EXISTS idx_recurring_services_client_id ON recurring_services(client_id);
CREATE INDEX IF NOT EXISTS idx_recurring_services_order_id ON recurring_services(order_id);
CREATE INDEX IF NOT EXISTS idx_recurring_services_status ON recurring_services(status);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ongoing_service_form_snapshots'
      AND column_name = 'id'
      AND data_type = 'bigint'
  ) THEN
    DROP TABLE IF EXISTS ongoing_service_form_snapshots CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ongoing_service_form_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  company_name VARCHAR(500),
  company_registration_number VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ongoing_service_form_snapshots_order_service UNIQUE (order_service_id)
);

CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_client_id
  ON ongoing_service_form_snapshots(client_id);
CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_order_id
  ON ongoing_service_form_snapshots(order_id);
CREATE INDEX IF NOT EXISTS idx_ongoing_service_form_snapshots_service_key
  ON ongoing_service_form_snapshots(service_key);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'service_client_document_requirements'
      AND column_name = 'id'
      AND data_type = 'bigint'
  ) THEN
    DROP TABLE IF EXISTS service_client_document_requirements CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS service_client_document_requirements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_key VARCHAR(120) NOT NULL,
  requirement_key VARCHAR(100) NOT NULL,
  document_name VARCHAR(255) NOT NULL,
  requirement_kind VARCHAR(40) NOT NULL DEFAULT 'document',
  stage_key VARCHAR(120),
  sequence_no INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_service_client_doc_req UNIQUE (service_key, requirement_key),
  CONSTRAINT service_client_doc_req_kind_check
    CHECK (requirement_kind IN ('document', 'form', 'letter', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_service_client_doc_req_service_key
  ON service_client_document_requirements(service_key)
  WHERE is_active = true;

-- Re-seed after bigint repair (idempotent; 128 also seeds on fresh installs).
INSERT INTO service_client_document_requirements
  (service_key, requirement_key, document_name, requirement_kind, sequence_no)
VALUES
  ('named_secretary_only', 'b10', 'B10', 'form', 10),
  ('named_secretary_only', 'resignation_letter', 'Resignation letter', 'letter', 20),
  ('named_secretary_only', 'meeting_minutes', 'Meeting minutes', 'document', 30),
  ('named_secretary_only', 'engagement_letter', 'Engagement letter', 'letter', 40),
  ('annual_registered_office_only', 'b2', 'B2', 'form', 10),
  ('annual_registered_office_only', 'meeting_minutes', 'Meeting minutes', 'document', 20),
  ('annual_registered_office_only', 'engagement_letter', 'Engagement letter', 'letter', 30),
  ('annual_company_secretarial', 'b77', 'B77', 'form', 10),
  ('annual_company_secretarial', 'engagement_letter', 'Engagement letter', 'letter', 20),
  ('shares_in_trust', 'engagement_letter', 'Engagement letter', 'letter', 10),
  ('shares_in_trust', 'stock_transfer_form', 'Stock transfer form', 'document', 20),
  ('shares_in_trust', 'meeting_minutes', 'Meeting minutes', 'document', 30),
  ('shares_in_trust', 'share_certificate', 'Share certificate', 'document', 40),
  ('ro_with_named_secretary', 'b10', 'B10', 'form', 10),
  ('ro_with_named_secretary', 'b2', 'B2', 'form', 15),
  ('ro_with_named_secretary', 'resignation_letter', 'Resignation letter', 'letter', 20),
  ('ro_with_named_secretary', 'meeting_minutes', 'Meeting minutes', 'document', 30),
  ('ro_with_named_secretary', 'engagement_letter', 'Engagement letter', 'letter', 40),
  ('cosec_with_named_secretary', 'b10', 'B10', 'form', 10),
  ('cosec_with_named_secretary', 'b77', 'B77', 'form', 15),
  ('cosec_with_named_secretary', 'resignation_letter', 'Resignation letter', 'letter', 20),
  ('cosec_with_named_secretary', 'meeting_minutes', 'Meeting minutes', 'document', 30),
  ('cosec_with_named_secretary', 'engagement_letter', 'Engagement letter', 'letter', 40),
  ('cosec_ro_service', 'b77', 'B77', 'form', 10),
  ('cosec_ro_service', 'b2', 'B2', 'form', 15),
  ('cosec_ro_service', 'meeting_minutes', 'Meeting minutes', 'document', 25),
  ('cosec_ro_service', 'engagement_letter', 'Engagement letter', 'letter', 30),
  ('cosec_ro_named_secretary', 'b10', 'B10', 'form', 10),
  ('cosec_ro_named_secretary', 'b2', 'B2', 'form', 12),
  ('cosec_ro_named_secretary', 'b77', 'B77', 'form', 14),
  ('cosec_ro_named_secretary', 'resignation_letter', 'Resignation letter', 'letter', 20),
  ('cosec_ro_named_secretary', 'meeting_minutes', 'Meeting minutes', 'document', 30),
  ('cosec_ro_named_secretary', 'engagement_letter', 'Engagement letter', 'letter', 40),
  ('branch_annual_compliance_ro_registered_agent', 'f3', 'F3', 'form', 10),
  ('branch_annual_compliance_ro_registered_agent', 'f4', 'F4', 'form', 15),
  ('branch_annual_compliance_ro_registered_agent', 'engagement_letter', 'Engagement letter', 'letter', 30),
  ('branch_annual_compliance_registered_agent', 'f3', 'F3', 'form', 10),
  ('branch_annual_compliance_registered_agent', 'engagement_letter', 'Engagement letter', 'letter', 20),
  ('virtual_office', 'engagement_letter', 'Engagement letter', 'letter', 10),
  ('mail_scanning', 'engagement_letter', 'Engagement letter', 'letter', 10),
  ('uk_annual_registered_office', 'ad01', 'AD01 (Companies House)', 'form', 10),
  ('uk_annual_registered_office', 'engagement_letter', 'Engagement letter', 'letter', 20),
  ('uk_annual_company_secretarial', 'ad01', 'AD01 (Companies House)', 'form', 10),
  ('uk_annual_company_secretarial', 'engagement_letter', 'Engagement letter', 'letter', 20),
  ('uk_annual_ro_and_cosec', 'ad01', 'AD01 (Companies House)', 'form', 10),
  ('uk_annual_ro_and_cosec', 'engagement_letter', 'Engagement letter', 'letter', 20)
ON CONFLICT (service_key, requirement_key) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'graph_mail_subscriptions'
      AND column_name = 'id'
      AND udt_name <> 'uuid'
  ) THEN
    DROP TABLE IF EXISTS graph_mail_subscriptions CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS graph_mail_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_email VARCHAR(255) NOT NULL,
  mailbox_type VARCHAR(50) NOT NULL,
  graph_subscription_id TEXT NOT NULL,
  resource_path TEXT NOT NULL,
  client_state TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_graph_mail_subscriptions_graph_id
  ON graph_mail_subscriptions (graph_subscription_id);

CREATE INDEX IF NOT EXISTS idx_graph_mail_subscriptions_mailbox_active
  ON graph_mail_subscriptions (mailbox_email) WHERE is_active = TRUE;
