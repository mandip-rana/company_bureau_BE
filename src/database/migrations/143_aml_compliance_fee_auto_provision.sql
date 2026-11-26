-- AML high-risk auto-provision: Compliance Fee order line (no order form).
-- Trigger services are derived dynamically from service_stage_templates.requires_aml
-- (backfilled from AML-related workflow stage keys).

-- ---------------------------------------------------------------------------
-- order_services: provision tracking
-- ---------------------------------------------------------------------------
ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS provision_source VARCHAR(40) NOT NULL DEFAULT 'order_form',
  ADD COLUMN IF NOT EXISTS triggered_by_order_service_id UUID REFERENCES order_services(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_services_provision_source_check'
  ) THEN
    ALTER TABLE order_services
      ADD CONSTRAINT order_services_provision_source_check
      CHECK (provision_source IN ('order_form', 'aml_risk_auto', 'manual'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_order_services_provision_source
  ON order_services(provision_source)
  WHERE provision_source <> 'order_form';

COMMENT ON COLUMN order_services.provision_source IS
  'order_form = portal submission; aml_risk_auto = Compliance Fee etc.; manual = staff-added.';
COMMENT ON COLUMN order_services.triggered_by_order_service_id IS
  'When provision_source is aml_risk_auto, the order_services row that triggered provisioning.';

-- ---------------------------------------------------------------------------
-- service_stage_templates: flag services that use AML workflow
-- ---------------------------------------------------------------------------
ALTER TABLE service_stage_templates
  ADD COLUMN IF NOT EXISTS requires_aml BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN service_stage_templates.requires_aml IS
  'When true, an active order line with this service_key can trigger Compliance Fee on High AML risk. '
  'Maintained by sync_service_stage_template_requires_aml() from template steps (aml_* / documents_aml_*).';

CREATE OR REPLACE FUNCTION sync_service_stage_template_requires_aml()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE service_stage_templates t
  SET requires_aml = EXISTS (
    SELECT 1
    FROM service_stage_template_steps s
    WHERE s.template_id = t.id
      AND (
        lower(s.stage_key) LIKE 'aml\_%' ESCAPE '\'
        OR lower(s.stage_key) LIKE 'documents\_aml\_%' ESCAPE '\'
      )
  ),
  updated_at = NOW()
  WHERE t.service_key IS DISTINCT FROM 'compliance_fee';

  UPDATE service_stage_templates
  SET requires_aml = false, updated_at = NOW()
  WHERE service_key = 'compliance_fee';
END;
$$;

COMMENT ON FUNCTION sync_service_stage_template_requires_aml() IS
  'Recompute requires_aml from workflow steps. Run after CRM adds/changes service templates.';

SELECT sync_service_stage_template_requires_aml();

-- ---------------------------------------------------------------------------
-- Fee rules (amount / risk band only — triggers come from service_stage_templates)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Provision audit / idempotency
-- ---------------------------------------------------------------------------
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
-- compliance_fee workflow template (idempotent)
-- ---------------------------------------------------------------------------
INSERT INTO service_stage_templates (service_key, name, is_active, requires_aml)
SELECT 'compliance_fee', 'Compliance Fee', true, false
WHERE NOT EXISTS (
  SELECT 1 FROM service_stage_templates WHERE service_key = 'compliance_fee' AND is_active = true
);

WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'compliance_fee' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
)
INSERT INTO service_stage_template_steps
  (template_id, stage_key, stage_name, sequence_no, is_terminal, is_reject_stage, allow_parallel, requires_note, requires_document, expected_duration_hours)
SELECT t.template_id, s.stage_key, s.stage_name, s.sequence_no, s.is_terminal, false, false, false, false, NULL
FROM t
JOIN (
  VALUES
    ('service_lodge_compliance_fee', 'Compliance Fee Lodge', 1, false),
    ('compliance_fee_complete', 'Compliance Fee Complete', 2, true)
) AS s(stage_key, stage_name, sequence_no, is_terminal)
ON true
WHERE NOT EXISTS (
  SELECT 1 FROM service_stage_template_steps x
  WHERE x.template_id = t.template_id AND x.stage_key = s.stage_key
);

WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'compliance_fee' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
steps AS (
  SELECT stage_key, sequence_no
  FROM service_stage_template_steps
  WHERE template_id = (SELECT template_id FROM t)
)
INSERT INTO workflow_stage_transitions (template_id, from_stage_key, to_stage_key, action, is_allowed)
SELECT t.template_id, s1.stage_key, s2.stage_key, 'advance', true
FROM t
JOIN steps s1 ON true
JOIN steps s2 ON s2.sequence_no = s1.sequence_no + 1
WHERE NOT EXISTS (
  SELECT 1 FROM workflow_stage_transitions w
  WHERE w.template_id = t.template_id
    AND w.from_stage_key = s1.stage_key
    AND w.to_stage_key = s2.stage_key
    AND w.action = 'advance'
);

SELECT sync_service_stage_template_requires_aml();
