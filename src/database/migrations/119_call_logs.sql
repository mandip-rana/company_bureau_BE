CREATE TABLE IF NOT EXISTS call_logs (
    id SERIAL PRIMARY KEY,
    payload JSONB,
    status VARCHAR(50),
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
