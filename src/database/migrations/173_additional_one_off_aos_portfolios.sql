-- Generic portfolios for additional one-off services (`*_aos`) + timeline activities.

CREATE TABLE IF NOT EXISTS additional_one_off_service_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  service_type_input VARCHAR(160),
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  company_name VARCHAR(500),
  contact_email VARCHAR(255),
  company_size VARCHAR(500),
  changes_since_incorporation BOOLEAN,
  changes_details TEXT,
  num_directors INT,
  directors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  financial_statements_option VARCHAR(600),
  financial_statements_pathway VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_additional_one_off_snapshots_order_service UNIQUE (order_service_id)
);

CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_client_id
  ON additional_one_off_service_snapshots(client_id);
CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_order_id
  ON additional_one_off_service_snapshots(order_id);
CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_service_key
  ON additional_one_off_service_snapshots(service_key);

CREATE TABLE IF NOT EXISTS service_portfolios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_service_id UUID NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_key VARCHAR(120) NOT NULL,
  portfolio_type VARCHAR(80) NOT NULL,
  current_stage VARCHAR(120),
  status VARCHAR(80),
  workflow_branch VARCHAR(80),
  portfolio_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_paid BOOLEAN DEFAULT false,
  company_name VARCHAR(500),
  company_number VARCHAR(80),
  ard DATE,
  ard_deadline DATE,
  invoice_ref VARCHAR(120),
  pps_ipn_value VARCHAR(300),
  accounts_value VARCHAR(300),
  vif_pps_value VARCHAR(300),
  notes TEXT,
  late_flag BOOLEAN DEFAULT false,
  late_fee_link_sent_at TIMESTAMPTZ,
  late_fee_paid_confirmed BOOLEAN DEFAULT false,
  assigned_owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_service_portfolios_order_service UNIQUE (order_service_id)
);

CREATE INDEX IF NOT EXISTS idx_service_portfolios_type_status
  ON service_portfolios(portfolio_type, status);
CREATE INDEX IF NOT EXISTS idx_service_portfolios_type
  ON service_portfolios(portfolio_type);
CREATE INDEX IF NOT EXISTS idx_service_portfolios_ard_deadline
  ON service_portfolios(ard_deadline);
CREATE INDEX IF NOT EXISTS idx_service_portfolios_late_flag
  ON service_portfolios(late_flag);
CREATE INDEX IF NOT EXISTS idx_service_portfolios_assigned_owner
  ON service_portfolios(assigned_owner_user_id);

CREATE TABLE IF NOT EXISTS portfolio_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id UUID NOT NULL REFERENCES service_portfolios(id) ON DELETE CASCADE,
  activity_type VARCHAR(80) NOT NULL DEFAULT 'note',
  note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_portfolio_activities_portfolio_id
  ON portfolio_activities(portfolio_id);
CREATE INDEX IF NOT EXISTS idx_portfolio_activities_created_at
  ON portfolio_activities(created_at DESC);

CREATE OR REPLACE FUNCTION trg_touch_additional_one_off_snapshots_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_additional_one_off_snapshots_updated_at
ON additional_one_off_service_snapshots;
CREATE TRIGGER trg_additional_one_off_snapshots_updated_at
BEFORE UPDATE ON additional_one_off_service_snapshots
FOR EACH ROW
EXECUTE FUNCTION trg_touch_additional_one_off_snapshots_updated_at();

CREATE OR REPLACE FUNCTION trg_service_portfolios_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION trg_service_portfolios_compute_deadline_and_late_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.ard IS NOT NULL THEN
    NEW.ard_deadline := (NEW.ard + INTERVAL '56 days')::date;
  ELSE
    NEW.ard_deadline := NULL;
  END IF;

  IF NEW.ard_deadline IS NULL THEN
    NEW.late_flag := false;
  ELSIF LOWER(COALESCE(NEW.current_stage, '')) IN ('submitted', 'registered') THEN
    NEW.late_flag := false;
  ELSE
    NEW.late_flag := (CURRENT_DATE > NEW.ard_deadline);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_portfolios_touch_updated_at ON service_portfolios;
CREATE TRIGGER trg_service_portfolios_touch_updated_at
BEFORE INSERT OR UPDATE ON service_portfolios
FOR EACH ROW
EXECUTE FUNCTION trg_service_portfolios_touch_updated_at();

DROP TRIGGER IF EXISTS trg_service_portfolios_compute_deadline ON service_portfolios;
CREATE TRIGGER trg_service_portfolios_compute_deadline
BEFORE INSERT OR UPDATE ON service_portfolios
FOR EACH ROW
EXECUTE FUNCTION trg_service_portfolios_compute_deadline_and_late_flag();

-- Backfill computed deadline where ARD already exists.
UPDATE service_portfolios
SET ard_deadline = (ard + INTERVAL '56 days')::date
WHERE ard IS NOT NULL
  AND (ard_deadline IS NULL OR ard_deadline <> (ard + INTERVAL '56 days')::date);

