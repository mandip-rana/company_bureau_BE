-- Task comments with optional @mentions (stored in task_comment_mention).

CREATE TABLE IF NOT EXISTS task_comment (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_task_comment_task_id ON task_comment(task_id)
  WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_task_comment_created_at ON task_comment(task_id, created_at);

CREATE TABLE IF NOT EXISTS task_comment_mention (
  task_comment_id BIGINT NOT NULL REFERENCES task_comment(id) ON DELETE CASCADE,
  mentioned_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_comment_id, mentioned_user_id)
);

CREATE INDEX IF NOT EXISTS idx_task_comment_mention_user ON task_comment_mention(mentioned_user_id);
