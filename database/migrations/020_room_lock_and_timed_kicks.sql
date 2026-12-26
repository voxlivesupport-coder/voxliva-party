ALTER TABLE rooms ADD COLUMN IF NOT EXISTS room_lock_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS room_pin_hash TEXT;

CREATE TABLE IF NOT EXISTS room_temp_kicks (
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kicked_by BIGINT REFERENCES users(id),
  kicked_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_room_temp_kicks_until ON room_temp_kicks(room_id, kicked_until);
