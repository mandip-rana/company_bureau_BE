-- Recurring (ongoing) service records, optional split orders from one submission, and
-- client-facing document checklists per service_key (separate from service_action_menus CRM actions).

-- ---------------------------------------------------------------------------
-- orders: link split child orders to root formation order (same submit)
-- ---------------------------------------------------------------------------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS parent_order_id UUID REFERENCES orders(id) ON DELETE SET NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS order_grouping_mode VARCHAR(40) NOT NULL DEFAULT 'combined';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_order_grouping_mode_check'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT orders_order_grouping_mode_check
      CHECK (order_grouping_mode IN ('combined', 'split_ongoing_orders'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_orders_parent_order_id ON orders(parent_order_id)
  WHERE parent_order_id IS NOT NULL;

COMMENT ON COLUMN orders.parent_order_id IS
  'When order_grouping_mode = split_ongoing_orders, ongoing-only child orders reference the primary formation order id.';
COMMENT ON COLUMN orders.order_grouping_mode IS
  'combined = single order (legacy default); split_ongoing_orders = formation+one-offs on root, each ongoing/recurring on its own order.';

-- ---------------------------------------------------------------------------
-- recurring_services: satellite to order_services (Sage-style fields optional)
-- ---------------------------------------------------------------------------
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

COMMENT ON TABLE recurring_services IS
  'Long-lived recurring / ongoing service row linked to order_services; created when an ongoing or recurring order line is materialised.';

CREATE OR REPLACE FUNCTION trg_touch_recurring_services_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recurring_services_updated_at ON recurring_services;
CREATE TRIGGER trg_recurring_services_updated_at
BEFORE UPDATE ON recurring_services
FOR EACH ROW
EXECUTE FUNCTION trg_touch_recurring_services_updated_at();

-- ---------------------------------------------------------------------------
-- service_client_document_requirements: client-provided docs/forms by service_key
-- (distinct from service_action_menus, which holds CRM operator quick actions.)
-- ---------------------------------------------------------------------------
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

COMMENT ON TABLE service_client_document_requirements IS
  'Checklist of documents/forms the client must supply for an order service key (document metadata only).';

CREATE OR REPLACE FUNCTION trg_touch_service_client_doc_req_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_client_doc_req_updated_at ON service_client_document_requirements;
CREATE TRIGGER trg_service_client_doc_req_updated_at
BEFORE UPDATE ON service_client_document_requirements
FOR EACH ROW
EXECUTE FUNCTION trg_touch_service_client_doc_req_updated_at();

-- Idempotent seeds (ON CONFLICT DO NOTHING)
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
