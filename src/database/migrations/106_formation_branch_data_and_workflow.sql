-- Branch formation: snapshot table + workflow alignment for service_key branch_formation.
--
-- Workflow seeds match CRM/production definitions (Branch Formation template): stage keys and
-- labels align with existing seeded data so this migration is idempotent when branch_formation
-- already exists.

CREATE TABLE IF NOT EXISTS formation_branch_data (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  lead_id BIGINT REFERENCES leads(id) ON DELETE SET NULL,
  order_form_request_id BIGINT REFERENCES order_form_requests(id) ON DELETE SET NULL,
  parent_company_legal_name TEXT,
  business_name_ireland TEXT,
  parent_jurisdiction TEXT,
  parent_registration_number TEXT,
  raw_payload_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_formation_branch_data_order_id UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_formation_branch_data_lead_id ON formation_branch_data(lead_id);

COMMENT ON TABLE formation_branch_data IS 'Irish branch registration snapshot; FK order_id. Columns can expand when portal JSON is finalised.';

-- Seed branch_formation template only when missing (idempotent with existing CRM seeds).
INSERT INTO service_stage_templates (service_key, name, is_active)
SELECT 'branch_formation', 'Branch Formation', true
WHERE NOT EXISTS (
  SELECT 1 FROM service_stage_templates WHERE service_key = 'branch_formation' AND is_active = true
);

-- Template steps: same sequence/keys as production Branch Formation workflow (9 stages).
WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'branch_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
)
INSERT INTO service_stage_template_steps
  (template_id, stage_key, stage_name, sequence_no, is_terminal, is_reject_stage, allow_parallel, requires_note, requires_document, expected_duration_hours)
SELECT t.template_id, s.stage_key, s.stage_name, s.sequence_no, s.is_terminal, s.is_reject_stage, false, false, false, NULL
FROM t
JOIN (
  VALUES
    ('documents_aml_requested', 'Documents & AML Requested', 1, false, false),
    ('documents_aml_received', 'Documents & AML Received', 2, false, false),
    ('requested_missing_info', 'Requested Missing Info', 3, false, false),
    ('f12_f13_forms_sent', 'F12 and F13 Forms Sent', 4, false, false),
    ('f12_f13_forms_received', 'F12 and F13 Forms Received', 5, false, false),
    ('branch_lodged', 'Branch Lodged', 6, false, false),
    ('returned_cro', 'Returned (CRO)', 7, false, false),
    ('branch_relodge', 'Branch Relodge', 8, false, false),
    ('branch_incorporated', 'Branch Incorporated', 9, true, false)
) AS s(stage_key, stage_name, sequence_no, is_terminal, is_reject_stage)
ON true
WHERE NOT EXISTS (
  SELECT 1
  FROM service_stage_template_steps x
  WHERE x.template_id = t.template_id AND x.stage_key = s.stage_key
);

-- Sequential advance transitions between consecutive steps (idempotent).
WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'branch_formation' AND is_active = true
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
  SELECT 1
  FROM workflow_stage_transitions w
  WHERE w.template_id = t.template_id
    AND w.from_stage_key = s1.stage_key
    AND w.to_stage_key = s2.stage_key
    AND w.action = 'advance'
);
