-- Recent rooms on the Home page: one row per (user, room) the user genuinely ENTERED, newest visit first.
-- Why a table: the app had no record of room visits at all (the "Recent" tab just listed every open room). Additive only: no existing table or row is touched.
CREATE TABLE IF NOT EXISTS room_recent (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  visited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);
CREATE INDEX IF NOT EXISTS idx_room_recent_user_time ON room_recent (user_id, visited_at DESC);
-- The Home "Followed" tabs look up "who follows X" / "who does X follow" constantly; make sure both directions are indexed (no-op if they already are).
CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows (followee_id);
CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows (follower_id);
