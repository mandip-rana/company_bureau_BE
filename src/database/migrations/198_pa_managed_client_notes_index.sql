-- Managed client notes index (notes are scoped per MC inside PA portal).

CREATE INDEX IF NOT EXISTS idx_pa_client_notes_managed_client_id
  ON pa_client_notes(managed_client_id);
