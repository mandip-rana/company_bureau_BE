-- Enable soft-delete retention cleanup for order_service_documents.

ALTER TABLE order_service_documents
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE order_service_documents
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_order_service_documents_retention_cleanup
  ON order_service_documents (deleted_at)
  WHERE is_deleted = true AND deleted_at IS NOT NULL;

