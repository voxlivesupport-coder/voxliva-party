-- 029: user-level blocks, private-message media (image / voice), profile background image.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id);

ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS media_url TEXT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE dm_messages DROP CONSTRAINT IF EXISTS dm_messages_kind_check;
ALTER TABLE dm_messages ADD CONSTRAINT dm_messages_kind_check CHECK (kind IN ('text','image','voice'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_bg_url TEXT;
