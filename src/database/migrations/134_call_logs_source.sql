ALTER TABLE call_logs
  ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'WEBHOOK';

COMMENT ON COLUMN call_logs.source IS 'WEBHOOK: 3CX webhook payload; CRON: fetchTranscriptions job summary.';
