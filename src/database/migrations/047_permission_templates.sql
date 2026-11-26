-- Permission Templates: reusable permission sets to pre-fill roles (no runtime dependency).
CREATE TABLE IF NOT EXISTS permission_templates (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        VARCHAR(255) NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_permission_templates_name_lower ON permission_templates (LOWER(TRIM(name)));

CREATE TABLE IF NOT EXISTS permission_template_items (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  template_id  INT NOT NULL REFERENCES permission_templates(id) ON DELETE CASCADE,
  section_id   INT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  can_view     BOOLEAN NOT NULL DEFAULT false,
  can_create   BOOLEAN NOT NULL DEFAULT false,
  can_edit     BOOLEAN NOT NULL DEFAULT false,
  can_delete   BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(template_id, section_id)
);

CREATE INDEX IF NOT EXISTS idx_permission_template_items_template_id ON permission_template_items(template_id);
CREATE INDEX IF NOT EXISTS idx_permission_template_items_section_id ON permission_template_items(section_id);

COMMENT ON TABLE permission_templates IS 'Reusable permission sets; applied to roles at create time to pre-fill role_permissions';
