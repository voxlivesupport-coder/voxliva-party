-- Replace the previous frame catalog with one premium, 15-day animated frame.
CREATE TABLE IF NOT EXISTS frame_purchase_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frame_id TEXT NOT NULL,
  price_diamonds BIGINT NOT NULL CHECK (price_diamonds = 500000),
  purchased_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  idempotency_key TEXT NOT NULL,
  UNIQUE(user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_frame_purchase_events_user ON frame_purchase_events(user_id, purchased_at DESC);
-- Remove old frame ownership and any old equipped frame. The new frame can only be bought after this migration.
DELETE FROM user_frames WHERE frame_id <> 'golden_fire_swirl';
UPDATE users SET equipped_frame = NULL WHERE equipped_frame IS NOT NULL AND equipped_frame <> 'golden_fire_swirl';
-- The new catalog is time-limited to 15 days; old ownership is not grandfathered.
DELETE FROM user_frames WHERE frame_id = 'golden_fire_swirl';
UPDATE users SET equipped_frame = NULL WHERE equipped_frame = 'golden_fire_swirl';
