-- Dynamic roles and section-based permissions (Settings > Roles).
-- sections: CRM areas (notifications, products, leads, tasks, etc.)
CREATE TABLE IF NOT EXISTS sections (
  id         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key        VARCHAR(100) NOT NULL UNIQUE,
  name       VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- roles: e.g. SUPER ADMIN, NOTIFICATION ALL, PRODUCT ALL
-- legacy_role: for JWT compatibility (admin | agent | customer); null = no legacy mapping
CREATE TABLE IF NOT EXISTS roles (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        VARCHAR(255) NOT NULL,
  description TEXT,
  legacy_role VARCHAR(50) CHECK (legacy_role IS NULL OR legacy_role IN ('admin', 'agent', 'customer')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_name_lower ON roles (LOWER(TRIM(name)));

-- role_permissions: per role, per section, which actions are allowed
CREATE TABLE IF NOT EXISTS role_permissions (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role_id      INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  section_id   INT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  can_view     BOOLEAN NOT NULL DEFAULT false,
  can_create   BOOLEAN NOT NULL DEFAULT false,
  can_edit     BOOLEAN NOT NULL DEFAULT false,
  can_delete   BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(role_id, section_id)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role_id ON role_permissions(role_id);
CREATE INDEX IF NOT EXISTS idx_role_permissions_section_id ON role_permissions(section_id);

-- user_roles: many-to-many user <-> roles
CREATE TABLE IF NOT EXISTS user_roles (
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id    INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles(role_id);

-- Seed default sections (CRM areas)
INSERT INTO sections (key, name) VALUES
  ('notifications', 'Notifications'),
  ('products', 'Products'),
  ('purchase_invoice', 'Purchase Invoice'),
  ('sales_invoice', 'Sales Invoice'),
  ('suppliers', 'Suppliers'),
  ('segments', 'Segmentation'),
  ('leads', 'Leads'),
  ('tasks', 'Tasks'),
  ('dashboard', 'Dashboard'),
  ('users', 'User Management'),
  ('settings', 'Settings')
ON CONFLICT (key) DO NOTHING;

-- Seed SUPER ADMIN role (legacy admin = full access)
INSERT INTO roles (name, description, legacy_role)
SELECT 'SUPER ADMIN', 'Has all the permissions', 'admin'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE LOWER(TRIM(name)) = 'super admin');
