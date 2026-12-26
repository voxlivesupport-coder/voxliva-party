-- Room follow (VoxLiva search screen: follow a user's room). Server-authoritative; was device-local.
CREATE TABLE room_follows (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);
CREATE INDEX idx_room_follows_user ON room_follows(user_id, created_at DESC);
