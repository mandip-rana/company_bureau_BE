-- Order service stage document uploads (metadata + S3 URL). Optional free-text document_type (no dropdown FK).

CREATE TABLE IF NOT EXISTS order_service_documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL REFERENCES order_services(id) ON DELETE CASCADE,
  stage_id BIGINT NOT NULL REFERENCES order_service_stages(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  document_type TEXT,
  file_name_original TEXT NOT NULL,
  file_key TEXT NOT NULL,
  file_url TEXT NOT NULL,
  mime_type TEXT,
  file_size_bytes BIGINT,
  uploaded_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_service_documents_order_id
  ON order_service_documents(order_id);
CREATE INDEX IF NOT EXISTS idx_order_service_documents_service_id
  ON order_service_documents(service_id);
CREATE INDEX IF NOT EXISTS idx_order_service_documents_stage_created
  ON order_service_documents(stage_id, created_at DESC);

COMMENT ON TABLE order_service_documents IS 'Files attached to an order service stage; stored under companybureau/order_service_documents/ in object storage.';
