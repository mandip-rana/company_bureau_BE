-- Additional service_action_menus seeds: Branch Formation & UK Company Formation side menus.
-- Idempotent (ON CONFLICT DO NOTHING). Requires 107_service_action_menus.sql applied first.

-- Branch Formation (F12 / F13 — matches service_stage_template_steps for branch_formation)
WITH tmpl AS (
  SELECT id AS service_template_id
  FROM service_stage_templates
  WHERE service_key = 'branch_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
v (action_key, action_name, sequence_no, stage_key) AS (
  VALUES
    ('reassign_service', 'Reassign Service', 1, NULL::varchar(120)),
    ('set_service_type', 'Set Service type', 2, NULL::varchar(120)),
    ('request_aml_branch_formation_documents', 'Request AML & Branch Formation Documents', 3, 'documents_aml_requested'),
    ('request_missing_information', 'Request Missing Information', 4, 'requested_missing_info'),
    ('send_f12_f13_forms_for_signature', 'Send F12 and F13 Forms for Signature', 5, 'f12_f13_forms_sent'),
    ('load_f12_f13_forms', 'Load F12 and F13 Forms', 6, 'f12_f13_forms_received'),
    ('request_signed_document', 'Request Signed Document', 7, NULL::varchar(120)),
    ('confirm_company_lodgement', 'Confirm Company Lodgement', 8, 'branch_lodged'),
    ('returned', 'Returned', 9, 'returned_cro'),
    ('company_incorporated', 'Company incorporated', 10, 'branch_incorporated'),
    ('send_pack', 'Send Pack', 11, NULL::varchar(120))
)
INSERT INTO service_action_menus (service_template_id, action_key, action_name, sequence_no, stage_key, is_active, is_shown)
SELECT t.service_template_id, v.action_key, v.action_name, v.sequence_no, v.stage_key, true, true
FROM tmpl t
CROSS JOIN v
ON CONFLICT ON CONSTRAINT uq_service_action_menus_template_action_key DO NOTHING;

-- UK Company Formation
WITH tmpl AS (
  SELECT id AS service_template_id
  FROM service_stage_templates
  WHERE service_key = 'uk_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
),
v (action_key, action_name, sequence_no, stage_key) AS (
  VALUES
    ('reassign_service', 'Reassign Service', 1, NULL::varchar(120)),
    ('set_service_type', 'Set Service type', 2, NULL::varchar(120)),
    ('request_aml_verification', 'Request AML Verification', 3, 'aml_sent'),
    ('request_uhy_approval', 'Request UHY Approval', 4, 'awaiting_uhy_approval'),
    ('request_missing_information', 'Request Missing Information', 5, 'request_missing_info'),
    ('lodge_to_cfs', 'Lodge to CFS', 6, 'sent_to_cfs'),
    ('returned', 'Returned', 7, 'returned'),
    ('relodge_to_cfs', 'Relodge to CFS', 8, 'relodge'),
    ('send_pack', 'Send Pack', 9, 'pack_sent')
)
INSERT INTO service_action_menus (service_template_id, action_key, action_name, sequence_no, stage_key, is_active, is_shown)
SELECT t.service_template_id, v.action_key, v.action_name, v.sequence_no, v.stage_key, true, true
FROM tmpl t
CROSS JOIN v
ON CONFLICT ON CONSTRAINT uq_service_action_menus_template_action_key DO NOTHING;
