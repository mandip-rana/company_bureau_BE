-- Commission module: settings, participants, line items, monthly summaries, RBAC.

ALTER TABLE catalog_services
  ADD COLUMN IF NOT EXISTS workflow_service_key VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_catalog_services_workflow_service_key
  ON catalog_services (LOWER(TRIM(workflow_service_key)))
  WHERE workflow_service_key IS NOT NULL AND TRIM(workflow_service_key) <> '';

COMMENT ON COLUMN catalog_services.workflow_service_key IS
  'Links catalog row to order_services.service_key for commission outlay/eligibility lookup.';

CREATE TABLE IF NOT EXISTS commission_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eligible_department_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  unit_slabs JSONB NOT NULL DEFAULT '[
    {"minUnits": 0, "maxUnits": 59, "ratePercent": 2.5},
    {"minUnits": 60, "maxUnits": 79, "ratePercent": 3},
    {"minUnits": 80, "maxUnits": 94, "ratePercent": 4},
    {"minUnits": 95, "maxUnits": null, "ratePercent": 5}
  ]'::jsonb,
  slab_applies_retroactively BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO commission_settings (eligible_department_ids)
SELECT '{}'::uuid[]
WHERE NOT EXISTS (SELECT 1 FROM commission_settings LIMIT 1);

CREATE TABLE IF NOT EXISTS commission_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_commission_participants_user UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_commission_participants_active
  ON commission_participants(user_id)
  WHERE is_active = true;

COMMENT ON TABLE commission_participants IS
  'Users enrolled in the commission program (replaces a flag on users).';

CREATE TABLE IF NOT EXISTS commission_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  salesperson_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  catalog_service_id UUID REFERENCES catalog_services(id) ON DELETE SET NULL,
  service_key VARCHAR(120),
  service_name VARCHAR(500),
  product_code VARCHAR(120),
  sale_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  outlay NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_commission_eligible BOOLEAN NOT NULL DEFAULT false,
  counts_as_unit BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  completed_at TIMESTAMPTZ NOT NULL,
  month_key VARCHAR(7) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_commission_line_items_status CHECK (status IN ('active', 'voided')),
  CONSTRAINT chk_commission_line_items_amounts CHECK (
    sale_amount >= 0 AND vat_amount >= 0 AND outlay >= 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_line_items_order_service_active
  ON commission_line_items(order_service_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_commission_line_items_salesperson_month
  ON commission_line_items(salesperson_user_id, month_key)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_commission_line_items_month
  ON commission_line_items(month_key);

CREATE TABLE IF NOT EXISTS commission_monthly_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salesperson_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_key VARCHAR(7) NOT NULL,
  total_units INT NOT NULL DEFAULT 0,
  gross_sales NUMERIC(14, 2) NOT NULL DEFAULT 0,
  vat_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  outlay_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_sales NUMERIC(14, 2) NOT NULL DEFAULT 0,
  commission_rate_percent NUMERIC(6, 3) NOT NULL DEFAULT 0,
  commission_earned NUMERIC(14, 2) NOT NULL DEFAULT 0,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_commission_monthly_summaries_user_month UNIQUE (salesperson_user_id, month_key)
);

CREATE INDEX IF NOT EXISTS idx_commission_monthly_summaries_month
  ON commission_monthly_summaries(month_key);

INSERT INTO sections (key, name)
SELECT v.key, v.name
FROM (
  VALUES
    ('commission_admin', 'Commission Admin')
) AS v(key, name)
WHERE NOT EXISTS (
  SELECT 1 FROM sections s WHERE s.key = v.key
);

COMMENT ON TABLE commission_line_items IS
  'One row per completed order service line (sale attribution snapshot).';
COMMENT ON TABLE commission_monthly_summaries IS
  'Cached monthly rollup per salesperson (units, net sales, slab rate, commission earned).';
COMMENT ON COLUMN commission_settings.eligible_department_ids IS
  'Only assignees in these departments are eligible for commission calculation.';
