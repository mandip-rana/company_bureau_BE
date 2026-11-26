-- Refresh tokens: store hashed only (never raw). Token rotation supported.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    VARCHAR(255) NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  revoked_at    TIMESTAMPTZ,
  replaced_by   INT REFERENCES refresh_tokens(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Only allow unique active tokens
CREATE UNIQUE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash
ON refresh_tokens(token_hash)
WHERE revoked_at IS NULL;

-- Index for fast lookup by user
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id
ON refresh_tokens(user_id);

-- Index for fast cleanup of expired tokens
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
ON refresh_tokens(expires_at);