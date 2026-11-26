-- Departments for user management (Settings > Departments).
CREATE TABLE IF NOT EXISTS departments (
  id         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(255) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_name_lower ON departments (LOWER(TRIM(name)));
COMMENT ON TABLE departments IS 'User departments; managed in Settings (Admin)';
