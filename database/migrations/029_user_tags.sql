-- Profile tags (Admin / Seller) shown next to the level badge. Granted ONLY from the admin control panel by user ID.
CREATE TABLE IF NOT EXISTS user_tags (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag        TEXT   NOT NULL CHECK (tag IN ('admin','seller')),
  granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_user_tags_tag ON user_tags(tag, granted_at DESC);
