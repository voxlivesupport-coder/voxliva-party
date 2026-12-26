-- Vehicles (animated entry effects) + admin-uploaded SVGA files. Purely additive: nothing existing is dropped or rewritten,
-- except that admin_asset_assignments.asset_type learns the new value 'vehicle'.

-- 1) SVGA files uploaded from the admin panel (frames and vehicles). The bytes live IN the database row (same idea as svg_assets):
--    an asset and its catalog row can never drift apart, and nothing depends on the host's disk surviving a redeploy.
CREATE TABLE IF NOT EXISTS svga_assets (
  id                TEXT PRIMARY KEY,
  kind              TEXT NOT NULL CHECK (kind IN ('frame','vehicle')),
  original_filename TEXT NOT NULL,
  storage_name      TEXT NOT NULL UNIQUE,
  sha256            TEXT NOT NULL,
  bytes             INTEGER NOT NULL CHECK (bytes > 0),
  content           BYTEA NOT NULL,
  width             INTEGER,
  height            INTEGER,
  fps               INTEGER,
  frames            INTEGER,
  has_audio         BOOLEAN NOT NULL DEFAULT false,
  created_by        BIGINT REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2) Admin-uploaded SVGA frames: the catalog row points at its svga_assets row (built-in frames keep svga_asset_id NULL).
ALTER TABLE frames_catalog ADD COLUMN IF NOT EXISTS svga_asset_id TEXT REFERENCES svga_assets(id);

-- 3) Vehicle catalog. A vehicle is a full-screen animated entry effect (SVGA, optionally with sound) that plays when the owner walks into a room.
--    The price floor (500,000 Diamonds) is enforced here AND in the service.
CREATE TABLE IF NOT EXISTS vehicles_catalog (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  asset_path        TEXT NOT NULL,
  svga_asset_id     TEXT REFERENCES svga_assets(id),
  original_filename TEXT,
  diamond_price     BIGINT NOT NULL CHECK (diamond_price >= 500000),
  duration_days     INTEGER CHECK (duration_days IS NULL OR duration_days BETWEEN 1 AND 3650),   -- NULL = permanent
  is_active         BOOLEAN NOT NULL DEFAULT true,
  width             INTEGER,
  height            INTEGER,
  fps               INTEGER,
  frames            INTEGER,
  has_audio         BOOLEAN NOT NULL DEFAULT false,
  bytes             INTEGER,
  created_by        BIGINT REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_vehicles_catalog_live ON vehicles_catalog(is_active, created_at) WHERE deleted_at IS NULL;

-- 4) Ownership + the one equipped vehicle per account.
CREATE TABLE IF NOT EXISTS user_vehicles (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id  TEXT   NOT NULL REFERENCES vehicles_catalog(id),
  expires_at  TIMESTAMPTZ NOT NULL,
  source      TEXT NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase','admin')),
  assigned_by BIGINT REFERENCES users(id),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vehicle_id)
);
CREATE INDEX IF NOT EXISTS idx_user_vehicles_expiry ON user_vehicles(expires_at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_vehicle TEXT;

-- 5) Purchase history (idempotent per user + key, like frame_purchase_events).
CREATE TABLE IF NOT EXISTS vehicle_purchase_events (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id      TEXT NOT NULL,
  price_diamonds  BIGINT NOT NULL CHECK (price_diamonds >= 0),
  purchased_at    TIMESTAMPTZ NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  idempotency_key TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_vehicle_purchase_events_user ON vehicle_purchase_events(user_id, purchased_at DESC);

-- 6) The admin assignment history may now also describe vehicles.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT con.conname FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid
           WHERE rel.relname = 'admin_asset_assignments' AND con.contype = 'c' AND pg_get_constraintdef(con.oid) ILIKE '%asset_type%'
  LOOP
    EXECUTE format('ALTER TABLE admin_asset_assignments DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE admin_asset_assignments ADD CONSTRAINT admin_asset_assignments_asset_type_check CHECK (asset_type IN ('frame','gift','vehicle'));

-- 7) The six animations supplied by the owner (already unpacked into normal transparent SVGA files, bundled under /assets/vehicles/).
--    Seeded ACTIVE at the 500,000 Diamond minimum, valid 30 days after purchase. Rename / re-price / deactivate them in Admin > Vehicles.
INSERT INTO vehicles_catalog(id, name, asset_path, original_filename, diamond_price, duration_days, is_active, width, height, fps, frames, has_audio, bytes) VALUES
 ('veh_lime_supercar',     'Lime Supercar',        '/assets/vehicles/lime_supercar.svga',     'Optimized-Animation-With-Sound.svga', 500000, 30, true, 720, 1280, 15,  90, true,  9040882),
 ('veh_royal_horse',       'Royal Horse',          '/assets/vehicles/royal_horse.svga',       'Optimized-Animation_8_.svga',         500000, 30, true, 720, 1280, 15,  45, true,  4386006),
 ('veh_neon_helicopter',   'Neon City Helicopter', '/assets/vehicles/neon_helicopter.svga',   'Optimized-Animation-1.svga',          500000, 30, true, 720, 1280, 15,  89, true,  5976580),
 ('veh_space_fighter',     'Space Fighter',        '/assets/vehicles/space_fighter.svga',     'Original-Animation-9.svga',           500000, 30, true, 750, 1334, 25, 101, false, 2711188),
 ('veh_romantic_magic',    'Romantic Magic',       '/assets/vehicles/romantic_magic.svga',    '01-Romantic-Magic-1.svga',            500000, 30, true, 720, 1280, 15,  98, true,  6084746),
 ('veh_national_day_flag', 'National Day Flag',    '/assets/vehicles/national_day_flag.svga', 'Optimized-Animation-3.svga',          500000, 30, true, 720, 1280, 15,  58, true,  7600530)
ON CONFLICT (id) DO NOTHING;
