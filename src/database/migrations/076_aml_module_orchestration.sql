-- AML HQ orchestration: profiles (extend legacy), parties, IDV sessions, assessments, webhooks, jurisdiction map.

-- Extend legacy aml_profiles (009_AML TABLE.sql)
ALTER TABLE aml_profiles
  ADD COLUMN IF NOT EXISTS external_client_id BIGINT,
  ADD COLUMN IF NOT EXISTS external_client_access_token TEXT,
  ADD COLUMN IF NOT EXISTS jurisdiction VARCHAR(10),
  ADD COLUMN IF NOT EXISTS engagement_type VARCHAR(80),
  ADD COLUMN IF NOT EXISTS due_diligence_level VARCHAR(80),
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE aml_profiles ALTER COLUMN status SET DEFAULT 'pending_sync';

UPDATE aml_profiles
SET external_client_id = CAST(NULLIF(TRIM(aml_hq_id), '') AS BIGINT)
WHERE external_client_id IS NULL
  AND aml_hq_id IS NOT NULL
  AND aml_hq_id ~ '^[0-9]+$';

ALTER TABLE aml_profiles DROP CONSTRAINT IF EXISTS aml_profiles_status_check;
ALTER TABLE aml_profiles
  ADD CONSTRAINT aml_profiles_status_check CHECK (
    status IS NULL
    OR status IN (
      'pending_sync',
      'synced',
      'idv_pending',
      'idv_complete',
      'risk_pending',
      'completed',
      'failed'
    )
  );

UPDATE aml_profiles
SET status = 'pending_sync'
WHERE status IS NOT NULL
  AND status NOT IN (
    'pending_sync',
    'synced',
    'idv_pending',
    'idv_complete',
    'risk_pending',
    'completed',
    'failed'
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_aml_profiles_client_id ON aml_profiles(client_id);

CREATE TABLE IF NOT EXISTS aml_parties (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aml_profile_id BIGINT NOT NULL REFERENCES aml_profiles(id) ON DELETE CASCADE,
  external_party_id BIGINT,
  party_type VARCHAR(30) NOT NULL,
  is_corporate BOOLEAN NOT NULL DEFAULT false,
  user_ref VARCHAR(220) NOT NULL,
  source_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT aml_parties_party_type_check CHECK (party_type IN ('director', 'shareholder', 'ubo')),
  CONSTRAINT aml_parties_user_ref_unique UNIQUE (user_ref)
);

CREATE INDEX IF NOT EXISTS idx_aml_parties_profile_id ON aml_parties(aml_profile_id);

CREATE TABLE IF NOT EXISTS aml_idv_sessions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aml_party_id BIGINT NOT NULL REFERENCES aml_parties(id) ON DELETE CASCADE,
  external_session_id BIGINT NOT NULL,
  access_token VARCHAR(512) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'pending',
  result VARCHAR(80),
  session_url TEXT,
  webhook_last_event_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT aml_idv_sessions_status_check CHECK (
    status IN ('pending', 'in_progress', 'completed', 'failed')
  ),
  CONSTRAINT aml_idv_sessions_external_unique UNIQUE (external_session_id)
);

CREATE INDEX IF NOT EXISTS idx_aml_idv_sessions_party_id ON aml_idv_sessions(aml_party_id);

CREATE TABLE IF NOT EXISTS aml_assessments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aml_profile_id BIGINT NOT NULL REFERENCES aml_profiles(id) ON DELETE CASCADE,
  external_assessment_id BIGINT NOT NULL,
  template_id BIGINT,
  status VARCHAR(50) NOT NULL DEFAULT 'inprogress',
  access_token VARCHAR(512),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT aml_assessments_external_unique UNIQUE (external_assessment_id)
);

CREATE INDEX IF NOT EXISTS idx_aml_assessments_profile_id ON aml_assessments(aml_profile_id);

CREATE TABLE IF NOT EXISTS aml_webhook_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id BIGINT NOT NULL,
  event_type VARCHAR(120) NOT NULL,
  payload JSONB,
  processed BOOLEAN NOT NULL DEFAULT false,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT aml_webhook_events_event_id_unique UNIQUE (event_id)
);

CREATE INDEX IF NOT EXISTS idx_aml_webhook_events_created ON aml_webhook_events(created_at DESC);

CREATE TABLE IF NOT EXISTS aml_jurisdiction_map (
  crm_code VARCHAR(20) PRIMARY KEY,
  aml_code VARCHAR(10) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO aml_jurisdiction_map (crm_code, aml_code) VALUES
  ('IR', 'IE'),
  ('IE', 'IE'),
  ('UK', 'GB'),
  ('GB', 'GB')
ON CONFLICT (crm_code) DO NOTHING;
