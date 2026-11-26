-- Internal shelf / readymade placeholder directors and CRM inventory of companies for sale.
-- Slot rule: a row consumes one directorship when director_id IS NOT NULL AND company_status <> 'SOLD'.

CREATE TABLE IF NOT EXISTS shelf_directors (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  max_directorships INT NOT NULL DEFAULT 25,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shelf_directors_max_directorships_non_negative CHECK (max_directorships >= 0)
);

CREATE INDEX IF NOT EXISTS idx_shelf_directors_active ON shelf_directors(is_active);
CREATE INDEX IF NOT EXISTS idx_shelf_directors_name ON shelf_directors(LOWER(last_name), LOWER(first_name));

CREATE TABLE IF NOT EXISTS readymade_company_inventory (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_status VARCHAR(40) NOT NULL,
  company_name TEXT NOT NULL,
  incorporation_date DATE,
  company_number VARCHAR(32),
  company_type VARCHAR(100),
  notes TEXT,
  director_id BIGINT REFERENCES shelf_directors(id) ON DELETE RESTRICT,
  shareholder TEXT,
  rbo TEXT,
  date_sold DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT readymade_company_inventory_status_check CHECK (
    company_status IN (
      'AWAITING_INCORPORATION',
      'AVAILABLE',
      'RESERVED',
      'SOLD'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_readymade_company_inventory_status ON readymade_company_inventory(company_status);
CREATE INDEX IF NOT EXISTS idx_readymade_company_inventory_director ON readymade_company_inventory(director_id);
CREATE INDEX IF NOT EXISTS idx_readymade_company_inventory_name_lower ON readymade_company_inventory(LOWER(company_name));
CREATE INDEX IF NOT EXISTS idx_readymade_company_inventory_company_number ON readymade_company_inventory(company_number);

COMMENT ON TABLE shelf_directors IS 'Internal placeholder directors for shelf/readymade companies; max_directorships caps concurrent non-SOLD inventory assignments.';
COMMENT ON TABLE readymade_company_inventory IS 'CRM stock of readymade companies; director slot freed when company_status = SOLD.';
