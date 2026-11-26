-- Observability: UI-queryable request traces + auth audit (Phase 1–2 foundation).

CREATE TABLE IF NOT EXISTS request_trace_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL,
  method VARCHAR(10) NOT NULL,
  route VARCHAR(512) NOT NULL,
  path VARCHAR(2048) NOT NULL,
  status_code INT NOT NULL,
  duration_ms INT,
  actor_type VARCHAR(32) NOT NULL DEFAULT 'anonymous',
  actor_id UUID,
  ip_hash VARCHAR(64),
  user_agent VARCHAR(512),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_request_trace_summaries_request_id
  ON request_trace_summaries(request_id);
CREATE INDEX IF NOT EXISTS idx_request_trace_summaries_created_at
  ON request_trace_summaries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_trace_summaries_status_code
  ON request_trace_summaries(status_code)
  WHERE status_code >= 400;
CREATE INDEX IF NOT EXISTS idx_request_trace_summaries_actor
  ON request_trace_summaries(actor_type, actor_id);
CREATE INDEX IF NOT EXISTS idx_request_trace_summaries_route
  ON request_trace_summaries(route);

COMMENT ON TABLE request_trace_summaries IS
  'Lightweight HTTP trace rows for Log Dashboard (mutations, errors, slow requests — not every GET).';

CREATE TABLE IF NOT EXISTS auth_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID,
  portal VARCHAR(16) NOT NULL DEFAULT 'crm',
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  failure_reason VARCHAR(255),
  ip_hash VARCHAR(64),
  user_agent VARCHAR(512),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_created_at
  ON auth_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_request_id
  ON auth_audit_logs(request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_user_id
  ON auth_audit_logs(user_id)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_pa_client_id
  ON auth_audit_logs(pa_client_id)
  WHERE pa_client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_action
  ON auth_audit_logs(action);

COMMENT ON TABLE auth_audit_logs IS
  'Security/auth events for Log Dashboard (CRM + PA portal login, logout, password flows).';

INSERT INTO sections (key, name)
SELECT v.key, v.name
FROM (
  VALUES
    ('system_logs', 'System Logs')
) AS v(key, name)
WHERE NOT EXISTS (
  SELECT 1 FROM sections s WHERE s.key = v.key
);
