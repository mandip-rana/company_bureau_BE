-- Global HTML templates + per-order/service generated document history (draft/final, PDF in object storage).

CREATE TABLE IF NOT EXISTS document_templates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  document_type TEXT NOT NULL,
  html_content TEXT NOT NULL,
  variables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_templates_is_active ON document_templates (is_active);
CREATE INDEX IF NOT EXISTS idx_document_templates_document_type ON document_templates (document_type);

CREATE TABLE IF NOT EXISTS generated_documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL REFERENCES order_services (id) ON DELETE CASCADE,
  template_id BIGINT NOT NULL REFERENCES document_templates (id) ON DELETE RESTRICT,
  document_type TEXT NOT NULL,
  html_content TEXT NOT NULL,
  pdf_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  version INT NOT NULL DEFAULT 1,
  created_by BIGINT REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_generated_documents_order_id ON generated_documents (order_id);
CREATE INDEX IF NOT EXISTS idx_generated_documents_service_id ON generated_documents (service_id);
CREATE INDEX IF NOT EXISTS idx_generated_documents_order_service_template
  ON generated_documents (order_id, service_id, template_id);

COMMENT ON TABLE document_templates IS 'Reusable HTML templates (Handlebars-style placeholders) for order service documents.';
COMMENT ON TABLE generated_documents IS 'Saved HTML snapshots and optional PDF URLs; versioned per order+service+template.';
