-- Log Dashboard Phase 2: background jobs + external integration request logs.

CREATE TABLE IF NOT EXISTS background_job_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID,
  queue_name VARCHAR(64) NOT NULL,
  job_name VARCHAR(128),
  job_id VARCHAR(128),
  status VARCHAR(32) NOT NULL,
  attempt INT NOT NULL DEFAULT 1,
  duration_ms INT,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_background_job_logs_created_at
  ON background_job_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_background_job_logs_request_id
  ON background_job_logs(request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_background_job_logs_queue_name
  ON background_job_logs(queue_name);
CREATE INDEX IF NOT EXISTS idx_background_job_logs_status
  ON background_job_logs(status);
CREATE INDEX IF NOT EXISTS idx_background_job_logs_job_id
  ON background_job_logs(job_id)
  WHERE job_id IS NOT NULL;

COMMENT ON TABLE background_job_logs IS
  'BullMQ / worker lifecycle events for Log Dashboard (created, started, completed, failed).';

CREATE TABLE IF NOT EXISTS integration_request_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID,
  integration VARCHAR(64) NOT NULL,
  operation VARCHAR(128) NOT NULL,
  method VARCHAR(10),
  endpoint VARCHAR(512) NOT NULL,
  status_code INT,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  duration_ms INT,
  retry_count INT NOT NULL DEFAULT 0,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_integration_request_logs_created_at
  ON integration_request_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_integration_request_logs_request_id
  ON integration_request_logs(request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_integration_request_logs_integration
  ON integration_request_logs(integration);
CREATE INDEX IF NOT EXISTS idx_integration_request_logs_success
  ON integration_request_logs(success)
  WHERE success = false;

COMMENT ON TABLE integration_request_logs IS
  'Outbound third-party API calls (AML HQ, Outlook, Xero, etc.) for Log Dashboard.';
