-- God of Power: explicit, auditable platform-assigned room moderation privilege.
-- Additive only; no existing user, wallet, room, or membership data is changed.
CREATE TABLE IF NOT EXISTS god_of_power_grants (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  granted_by BIGINT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS god_of_power_audit (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  target_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gop_audit_created ON god_of_power_audit(created_at DESC);
CREATE TABLE IF NOT EXISTS god_of_power_theme_bans (
  theme_key TEXT PRIMARY KEY,
  banned_by BIGINT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
