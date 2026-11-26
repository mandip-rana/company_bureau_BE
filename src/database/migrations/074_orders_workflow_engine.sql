-- Multi-service order workflow engine (DB-driven templates, runtime stages, audited transitions).

-- 1) Extend orders header for workflow-ready fields.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS lead_id BIGINT REFERENCES leads(id),
  ADD COLUMN IF NOT EXISTS ordered_on TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS invoice_status VARCHAR(50) NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(50) NOT NULL DEFAULT 'not_required';

-- Normalize status shape to workflow-friendly values.
DO $$
BEGIN
  -- Drop previous constraint if present (from older incremental rollout).
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_status_check'
  ) THEN
    ALTER TABLE orders DROP CONSTRAINT orders_status_check;
  END IF;
END $$;

ALTER TABLE orders
  ALTER COLUMN status SET DEFAULT 'in_progress';

UPDATE orders
SET status = CASE
  WHEN status = 'In progress' THEN 'in_progress'
  WHEN status = 'Completed' THEN 'completed'
  WHEN status = 'Cancelled' THEN 'cancelled'
  WHEN status IN ('in_progress', 'completed', 'cancelled') THEN status
  ELSE 'in_progress'
END
WHERE status IS NULL OR status NOT IN ('in_progress', 'completed', 'cancelled');

ALTER TABLE orders
  ADD CONSTRAINT orders_status_check
  CHECK (status IN ('in_progress', 'completed', 'cancelled'));

-- 2) Service workflow templates.
CREATE TABLE IF NOT EXISTS service_stage_templates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_key VARCHAR(120) NOT NULL,
  name VARCHAR(200) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_service_stage_templates_service_key_active
  ON service_stage_templates(service_key)
  WHERE is_active = true;

CREATE TABLE IF NOT EXISTS service_stage_template_steps (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  template_id BIGINT NOT NULL REFERENCES service_stage_templates(id) ON DELETE CASCADE,
  stage_key VARCHAR(120) NOT NULL,
  stage_name VARCHAR(200) NOT NULL,
  sequence_no INT NOT NULL,
  is_terminal BOOLEAN NOT NULL DEFAULT false,
  is_reject_stage BOOLEAN NOT NULL DEFAULT false,
  allow_parallel BOOLEAN NOT NULL DEFAULT false,
  requires_note BOOLEAN NOT NULL DEFAULT false,
  requires_document BOOLEAN NOT NULL DEFAULT false,
  expected_duration_hours INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_service_stage_template_steps_template_stage_key
  ON service_stage_template_steps(template_id, stage_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_stage_template_steps_template_sequence
  ON service_stage_template_steps(template_id, sequence_no);

CREATE TABLE IF NOT EXISTS workflow_stage_transitions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  template_id BIGINT NOT NULL REFERENCES service_stage_templates(id) ON DELETE CASCADE,
  from_stage_key VARCHAR(120) NOT NULL,
  to_stage_key VARCHAR(120) NOT NULL,
  action VARCHAR(40) NOT NULL, -- advance, reject, skip, reopen
  is_allowed BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_stage_transitions_rule
  ON workflow_stage_transitions(template_id, from_stage_key, to_stage_key, action);

-- 3) Runtime execution tables.
CREATE TABLE IF NOT EXISTS order_services (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  service_name VARCHAR(200) NOT NULL,
  service_type VARCHAR(50), -- one_off, recurring
  department_id BIGINT REFERENCES departments(id),
  assigned_to_user_id INT REFERENCES users(id),
  service_cost NUMERIC(12, 2),
  status VARCHAR(30) NOT NULL DEFAULT 'active', -- active, completed, cancelled
  current_stage_instance_id BIGINT,
  raw_source_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_services_status_check CHECK (status IN ('active', 'completed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_order_services_order_id ON order_services(order_id);
CREATE INDEX IF NOT EXISTS idx_order_services_assigned_to ON order_services(assigned_to_user_id);

CREATE TABLE IF NOT EXISTS order_service_stages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_service_id BIGINT NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  stage_template_id BIGINT REFERENCES service_stage_template_steps(id) ON DELETE SET NULL,
  stage_key VARCHAR(120) NOT NULL,
  stage_name VARCHAR(200) NOT NULL,
  sequence_no INT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending, active, completed, skipped, cancelled
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  completed_by INT REFERENCES users(id),
  expected_duration_hours INT,
  actual_duration_hours INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_service_stages_status_check CHECK (status IN ('pending', 'active', 'completed', 'skipped', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_order_service_stages_order_service_id ON order_service_stages(order_service_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_service_stages_order_service_sequence
  ON order_service_stages(order_service_id, sequence_no);

ALTER TABLE order_services
  ADD CONSTRAINT fk_order_services_current_stage
  FOREIGN KEY (current_stage_instance_id) REFERENCES order_service_stages(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS order_service_stage_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_service_id BIGINT NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  from_stage_id BIGINT REFERENCES order_service_stages(id) ON DELETE SET NULL,
  to_stage_id BIGINT REFERENCES order_service_stages(id) ON DELETE SET NULL,
  action VARCHAR(40) NOT NULL,
  note TEXT,
  metadata JSONB,
  performed_by_user_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_service_stage_events_order_service_id
  ON order_service_stage_events(order_service_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_service_assignments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_service_id BIGINT NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  assigned_to_user_id INT REFERENCES users(id),
  assigned_by INT REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_service_assignments_service_id
  ON order_service_assignments(order_service_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS order_submission_services (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id BIGINT NOT NULL REFERENCES order_form_submissions(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  service_name VARCHAR(200) NOT NULL,
  extracted_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_submission_services_submission_id
  ON order_submission_services(submission_id);

CREATE TABLE IF NOT EXISTS order_payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'EUR',
  payment_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  payment_method VARCHAR(80),
  transaction_ref VARCHAR(150),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_payments_order_id ON order_payments(order_id);

-- 4) Seed baseline template for company formation workflow (idempotent).
INSERT INTO service_stage_templates (service_key, name, is_active)
SELECT 'company_formation', 'Company Formation Workflow', true
WHERE NOT EXISTS (
  SELECT 1 FROM service_stage_templates WHERE service_key = 'company_formation' AND is_active = true
);

WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'company_formation' AND is_active = true
  ORDER BY id DESC
  LIMIT 1
)
INSERT INTO service_stage_template_steps
  (template_id, stage_key, stage_name, sequence_no, is_terminal, is_reject_stage, allow_parallel, requires_note, requires_document, expected_duration_hours)
SELECT t.template_id, s.stage_key, s.stage_name, s.sequence_no, s.is_terminal, s.is_reject_stage, false, false, false, NULL
FROM t
JOIN (
  VALUES
    ('aml_sent', 'AML Sent', 1, false, false),
    ('aml_received', 'AML Received', 2, false, false),
    ('name_check', 'Name Check', 3, false, false),
    ('sent_to_diligent', 'Sent to Diligent', 4, false, false),
    ('request_missing_info', 'Request Missing Info', 5, false, false),
    ('a1_subs_received', 'A1 & Subs Received', 6, false, false),
    ('sent_to_client', 'Sent to Client', 7, false, false),
    ('signed_from_client', 'Signed from Client', 8, false, false),
    ('company_lodge', 'Company Lodge', 9, false, false),
    ('returned_cro', 'Returned (CRO)', 10, false, false),
    ('company_re_lodge', 'Company Relodge', 11, true, false)
) AS s(stage_key, stage_name, sequence_no, is_terminal, is_reject_stage)
ON true
WHERE NOT EXISTS (
  SELECT 1
  FROM service_stage_template_steps x
  WHERE x.template_id = t.template_id AND x.stage_key = s.stage_key
);

WITH t AS (
  SELECT id AS template_id
  FROM service_stage_templates
  WHERE service_key = 'company_formation' AND is_active = true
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
