-- Per runtime order-service stage: configurable actions (e.g. EMAIL, DOCUMENT REQUEST).
-- meta: JSONB for full mail body and other payload (filled by future APIs).
-- stage_action_documents: many-to-many link from one stage action to order_service_documents.

CREATE TABLE IF NOT EXISTS stage_actions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stage_id BIGINT NOT NULL REFERENCES order_service_stages(id) ON DELETE CASCADE,
  action_type VARCHAR(80) NOT NULL,
  email_body_id BIGINT REFERENCES email_mail_bodies(id) ON DELETE SET NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stage_actions_stage_id ON stage_actions(stage_id);
CREATE INDEX IF NOT EXISTS idx_stage_actions_action_type ON stage_actions(action_type);

COMMENT ON TABLE stage_actions IS 'Actions to run for an order_service_stages row; meta stores full mail body etc. for later sending.';
COMMENT ON COLUMN stage_actions.meta IS 'Arbitrary JSON (e.g. full email HTML/text); email_body_id optional template reference.';

CREATE TABLE IF NOT EXISTS stage_action_documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stage_action_id BIGINT NOT NULL REFERENCES stage_actions(id) ON DELETE CASCADE,
  document_id BIGINT NOT NULL REFERENCES order_service_documents(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_stage_action_documents_action_document UNIQUE (stage_action_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_stage_action_documents_stage_action_id
  ON stage_action_documents(stage_action_id);
CREATE INDEX IF NOT EXISTS idx_stage_action_documents_document_id
  ON stage_action_documents(document_id);

COMMENT ON TABLE stage_action_documents IS 'Links multiple order_service_documents to one stage_actions row.';
