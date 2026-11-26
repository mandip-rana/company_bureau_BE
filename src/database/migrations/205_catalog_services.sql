-- CRM service catalog (Settings > Services): Xero mapping and tiered pricing (Standard / PA / client overrides).

CREATE TABLE IF NOT EXISTS catalog_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_service_id VARCHAR(50),
  service_name VARCHAR(500) NOT NULL,
  service_code VARCHAR(120),
  xero_product_name VARCHAR(500),
  xero_account_name VARCHAR(500),
  standard_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pa_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  vat_percent NUMERIC(5, 2) NOT NULL DEFAULT 23,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_catalog_services_vat_percent CHECK (vat_percent >= 0 AND vat_percent <= 100),
  CONSTRAINT chk_catalog_services_standard_price CHECK (standard_price >= 0),
  CONSTRAINT chk_catalog_services_pa_price CHECK (pa_price >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_services_external_service_id
  ON catalog_services (external_service_id)
  WHERE external_service_id IS NOT NULL AND TRIM(external_service_id) <> '';

CREATE INDEX IF NOT EXISTS idx_catalog_services_name_lower ON catalog_services (LOWER(service_name));
CREATE INDEX IF NOT EXISTS idx_catalog_services_service_code
  ON catalog_services (service_code) WHERE service_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_catalog_services_active ON catalog_services (is_active, service_name);

CREATE TABLE IF NOT EXISTS catalog_service_client_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_service_id UUID NOT NULL REFERENCES catalog_services(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  price NUMERIC(12, 2) NOT NULL,
  vat_percent NUMERIC(5, 2),
  notes TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_catalog_service_client_prices UNIQUE (catalog_service_id, client_id),
  CONSTRAINT chk_catalog_service_client_prices_price CHECK (price >= 0),
  CONSTRAINT chk_catalog_service_client_prices_vat CHECK (
    vat_percent IS NULL OR (vat_percent >= 0 AND vat_percent <= 100)
  )
);

CREATE INDEX IF NOT EXISTS idx_catalog_service_client_prices_client
  ON catalog_service_client_prices (client_id);

CREATE TABLE IF NOT EXISTS catalog_service_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_service_id UUID REFERENCES catalog_services(id) ON DELETE SET NULL,
  catalog_service_client_price_id UUID REFERENCES catalog_service_client_prices(id) ON DELETE SET NULL,
  change_type VARCHAR(40) NOT NULL,
  summary TEXT,
  old_value JSONB,
  new_value JSONB,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_service_price_history_service
  ON catalog_service_price_history (catalog_service_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_service_price_history_client_price
  ON catalog_service_price_history (catalog_service_client_price_id, created_at DESC);

COMMENT ON TABLE catalog_services IS
  'CRM service catalog: external Service ID (e.g. WooCommerce), Xero mapping, Standard vs PA pricing.';
COMMENT ON TABLE catalog_service_client_prices IS
  'Per-client service price overrides (highest priority in pricing resolution).';
COMMENT ON TABLE catalog_service_price_history IS
  'Audit trail for global service pricing and client-specific overrides.';

-- Align RBAC section label with CRM terminology (section key remains `products` for existing permissions).
UPDATE sections SET name = 'Services' WHERE key = 'products';
