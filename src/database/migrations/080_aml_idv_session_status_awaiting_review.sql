-- Allow AML HQ intermediate IDV states (e.g. awaiting_review after user submits, before analyst approval).
ALTER TABLE aml_idv_sessions DROP CONSTRAINT IF EXISTS aml_idv_sessions_status_check;
ALTER TABLE aml_idv_sessions
  ADD CONSTRAINT aml_idv_sessions_status_check CHECK (
    status IN (
      'pending',
      'in_progress',
      'awaiting_review',
      'completed',
      'failed'
    )
  );
