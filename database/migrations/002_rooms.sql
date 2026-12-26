-- One open room per owner; per-room bans.
CREATE UNIQUE INDEX uq_rooms_owner_open ON rooms(owner_id) WHERE closed_at IS NULL;

CREATE TABLE room_bans (
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  banned_by  BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
