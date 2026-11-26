-- 3CX call webhooks: replaces legacy placeholder from 012_CALLS TABLE (3CX later).sql
-- Renumbered from 106_ to 118_ after merge with feature/merge-rbac (106–117 used).
DROP TABLE IF EXISTS calls CASCADE;

CREATE TABLE calls (
  id SERIAL PRIMARY KEY,
  cx_call_id VARCHAR(255) NOT NULL UNIQUE,
  external_number VARCHAR(255),
  agent_extension VARCHAR(100),
  direction VARCHAR(50),
  duration_seconds INT,
  transcript TEXT,
  status VARCHAR(50) NOT NULL DEFAULT 'Unassigned',
  started_at TIMESTAMPTZ,
  client_id BIGINT REFERENCES clients (id) ON DELETE SET NULL
);

CREATE INDEX idx_calls_client_id ON calls (client_id);
CREATE INDEX idx_calls_started_at ON calls (started_at DESC);
