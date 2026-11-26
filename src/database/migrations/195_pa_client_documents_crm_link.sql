-- Link PA portal reliance letter uploads to CRM client_documents.

ALTER TABLE pa_client_documents
  ADD COLUMN IF NOT EXISTS crm_client_document_id UUID REFERENCES client_documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pa_client_documents_crm_doc
  ON pa_client_documents(crm_client_document_id)
  WHERE crm_client_document_id IS NOT NULL;

COMMENT ON COLUMN pa_client_documents.crm_client_document_id IS
  'CRM client_documents row created when PA uploads signed reliance letter.';
