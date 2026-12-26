-- Per-room chat ban (moderation). A chat-banned user stays in the room and on the mic but cannot post chat messages there.
-- Additive only: no existing table or row is touched.
CREATE TABLE IF NOT EXISTS room_chat_bans (
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  banned_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
