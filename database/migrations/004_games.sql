-- Server-side state for gifts stats, rocket progress, frames store and lucky bags.
CREATE TABLE user_stats (
  user_id   BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  gifted    BIGINT NOT NULL DEFAULT 0 CHECK (gifted >= 0),    -- total diamonds the user has gifted (wealth/level)
  received  BIGINT NOT NULL DEFAULT 0 CHECK (received >= 0)   -- total diamonds-worth of gifts received (charm/rank)
);
CREATE TABLE game_state (
  key        TEXT PRIMARY KEY,                                 -- e.g. rocket:<roomId>
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE user_frames (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frame_id   TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, frame_id)
);
ALTER TABLE users ADD COLUMN equipped_frame TEXT;
CREATE TABLE lucky_bags (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_id   BIGINT NOT NULL REFERENCES users(id),
  amount      BIGINT NOT NULL CHECK (amount > 0),
  slots       INTEGER NOT NULL,
  claimed     INTEGER NOT NULL,
  refunded    BIGINT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE lucky_bag_claims (
  bag_id   UUID NOT NULL REFERENCES lucky_bags(id) ON DELETE CASCADE,
  user_id  BIGINT NOT NULL REFERENCES users(id),
  amount   BIGINT NOT NULL CHECK (amount > 0),
  PRIMARY KEY (bag_id, user_id)
);
CREATE INDEX idx_ledger_kind ON wallet_ledger(user_id, kind, created_at DESC);
