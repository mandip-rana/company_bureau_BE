-- Allow documents attached to an order line item without a workflow stage (service-level uploads).

ALTER TABLE order_service_documents
  ALTER COLUMN stage_id DROP NOT NULL;

COMMENT ON COLUMN order_service_documents.stage_id IS
  'Runtime stage when set; NULL = uploaded at order-service scope (not tied to a stage).';
