-- "Clear chat" markers (also the audit record: who, when, up to which message). Additive only; dm_messages is not modified.
CREATE TABLE dm_clears (
  user_low BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cleared_id BIGINT NOT NULL,
  cleared_by BIGINT NOT NULL,
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_low, user_high, cleared_id)
);
