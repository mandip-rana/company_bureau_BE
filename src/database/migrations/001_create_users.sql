-- Users table for Company Bureau CRM (Modular Monolith).
-- Referenced by enquiries.assigned_to_user_id and enquiries.assigned_by_user_id for lead assignment.
CREATE TABLE IF NOT EXISTS users (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role         VARCHAR(50) NOT NULL DEFAULT 'customer',
  first_name   VARCHAR(255),
  last_name    VARCHAR(255),
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
