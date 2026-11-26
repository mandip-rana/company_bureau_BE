-- Links stage_actions to generated_documents (final PDFs), parallel to stage_action_documents → order_service_documents.

CREATE TABLE IF NOT EXISTS stage_action_generated_documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stage_action_id BIGINT NOT NULL REFERENCES stage_actions (id) ON DELETE CASCADE,
  generated_document_id BIGINT NOT NULL REFERENCES generated_documents (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_stage_action_generated_documents_action_document UNIQUE (stage_action_id, generated_document_id)
);

CREATE INDEX IF NOT EXISTS idx_stage_action_generated_documents_stage_action_id
  ON stage_action_generated_documents (stage_action_id);
CREATE INDEX IF NOT EXISTS idx_stage_action_generated_documents_generated_document_id
  ON stage_action_generated_documents (generated_document_id);

COMMENT ON TABLE stage_action_generated_documents IS 'Links generated_documents (e.g. final PDF) to a stage_actions row alongside stage_action_documents.';
