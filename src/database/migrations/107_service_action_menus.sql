-- Side-menu / quick actions per service template (UI ordering). Optional stage_key links a row to
-- service_stage_template_steps.stage_key for the same template when the action aligns with workflow.

CREATE TABLE IF NOT EXISTS service_action_menus (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_template_id BIGINT NOT NULL REFERENCES service_stage_templates(id) ON DELETE CASCADE,
  action_key VARCHAR(100) NOT NULL,
  action_name VARCHAR(255) NOT NULL,
  sequence_no INT NOT NULL,
  stage_key VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_shown BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_service_action_menus_template_action_key UNIQUE (service_template_id, action_key)
);

CREATE INDEX IF NOT EXISTS idx_service_action_menus_template_id
  ON service_action_menus(service_template_id);

CREATE INDEX IF NOT EXISTS idx_service_action_menus_template_sequence
  ON service_action_menus(service_template_id, sequence_no);

COMMENT ON TABLE service_action_menus IS
  'Ordered UI actions (e.g. formation side menu) per service_stage_templates row; stage_key optionally maps to workflow step keys.';

COMMENT ON COLUMN service_action_menus.stage_key IS
  'When set, matches service_stage_template_steps.stage_key for this service_template_id (informational / UI).';

CREATE OR REPLACE FUNCTION trg_touch_service_action_menus_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_action_menus_updated_at ON service_action_menus;
CREATE TRIGGER trg_service_action_menus_updated_at
BEFORE UPDATE ON service_action_menus
FOR EACH ROW
EXECUTE FUNCTION trg_touch_service_action_menus_updated_at();

-- ---------------------------------------------------------------------------
-- Seeds: company_formation, express_formation, readymade_formation (idempotent).
-- Resolves template by service_key (newest active row), same as application lookup.
-- ---------------------------------------------------------------------------

-- Company Formation — "Formation Menu" (11 items)
WITH tmpl AS (
  SELECT id AS service_template_id
  FROM service_stage_templates
  WHERE service_key = 'company_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
v (action_key, action_name, sequence_no, stage_key) AS (
  VALUES
    ('reassign_service', 'Reassign Service', 1, NULL::varchar(120)),
    ('service_setting', 'Service Setting', 2, NULL::varchar(120)),
    ('request_aml_verification', 'Request AML Verification', 3, 'aml_sent'),
    ('create_company_in_diligent', 'Create Company in Diligent', 4, 'sent_to_diligent'),
    ('request_missing_information', 'Request Missing Information', 5, 'request_missing_info'),
    ('send_documents_for_signature', 'Send Documents for Signature', 6, 'sent_to_client'),
    ('request_signed_document', 'Request Signed Document', 7, 'signed_from_client'),
    ('confirm_company_lodgement', 'Confirm Company Lodgement', 8, 'company_lodge'),
    ('returned', 'Returned', 9, 'returned_cro'),
    ('order_seal', 'Order Seal', 10, 'seal_ordered'),
    ('send_pack', 'Send Pack', 11, 'pack_sent')
)
INSERT INTO service_action_menus (service_template_id, action_key, action_name, sequence_no, stage_key, is_active, is_shown)
SELECT t.service_template_id, v.action_key, v.action_name, v.sequence_no, v.stage_key, true, true
FROM tmpl t
CROSS JOIN v
ON CONFLICT ON CONSTRAINT uq_service_action_menus_template_action_key DO NOTHING;

-- Express Company Formation — Express menu (13 items)
WITH tmpl AS (
  SELECT id AS service_template_id
  FROM service_stage_templates
  WHERE service_key = 'express_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
v (action_key, action_name, sequence_no, stage_key) AS (
  VALUES
    ('reassign_service', 'Reassign Service', 1, NULL::varchar(120)),
    ('set_service_type', 'Set Service type', 2, NULL::varchar(120)),
    ('request_missing_information', 'Request Missing Information', 3, 'request_missing_info'),
    ('lodge_express_company', 'Lodge Express Company', 4, 'company_lodged'),
    ('generate_send_invoice', 'Generate & Send Invoice', 5, 'invoice_sent'),
    ('company_incorporated', 'Company incorporated', 6, 'company_incorporated'),
    ('order_seal', 'Order Seal', 7, NULL::varchar(120)),
    ('send_b10_ongoing_docs', 'Send B10 & Ongoing Docs', 8, NULL::varchar(120)),
    ('request_signed_b10', 'Request Signed B10', 9, NULL::varchar(120)),
    ('lodge_b10', 'Lodge B10', 10, NULL::varchar(120)),
    ('b10_returned', 'B10 Returned', 11, NULL::varchar(120)),
    ('mark_b10_registered', 'Mark B10 Registered', 12, NULL::varchar(120)),
    ('send_incorporation_pack', 'Send Incorporation Pack', 13, NULL::varchar(120))
)
INSERT INTO service_action_menus (service_template_id, action_key, action_name, sequence_no, stage_key, is_active, is_shown)
SELECT t.service_template_id, v.action_key, v.action_name, v.sequence_no, v.stage_key, true, true
FROM tmpl t
CROSS JOIN v
ON CONFLICT ON CONSTRAINT uq_service_action_menus_template_action_key DO NOTHING;

-- Readymade Formation — ReadymadeCompany menu (10 items)
WITH tmpl AS (
  SELECT id AS service_template_id
  FROM service_stage_templates
  WHERE service_key = 'readymade_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
v (action_key, action_name, sequence_no, stage_key) AS (
  VALUES
    ('reassign_service', 'Reassign Service', 1, NULL::varchar(120)),
    ('set_service_type', 'Set Service type', 2, NULL::varchar(120)),
    ('request_aml_verification', 'Request AML Verification', 3, 'aml_sent'),
    ('request_missing_information', 'Request Missing Information', 4, 'request_missing_info'),
    ('send_b10_ongoing_docs', 'Send B10 & Ongoing Docs', 5, 'b10_ongoing_docs_sent'),
    ('request_signed_b10', 'Request Signed B10', 6, 'b10_received'),
    ('lodge_b10', 'Lodge B10', 7, 'b10_lodged'),
    ('b10_returned', 'B10 Returned', 8, 'returned_cro'),
    ('mark_b10_registered', 'Mark B10 Registered', 9, 'b10_registered'),
    ('send_incorporation_pack', 'Send Incorporation Pack', 10, 'pack_sent')
)
INSERT INTO service_action_menus (service_template_id, action_key, action_name, sequence_no, stage_key, is_active, is_shown)
SELECT t.service_template_id, v.action_key, v.action_name, v.sequence_no, v.stage_key, true, true
FROM tmpl t
CROSS JOIN v
ON CONFLICT ON CONSTRAINT uq_service_action_menus_template_action_key DO NOTHING;
