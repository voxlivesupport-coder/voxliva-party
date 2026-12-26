-- Custom Video Gifts: admin-uploaded 7-10 s video gifts. Purely additive: no existing row, column or constraint is changed or dropped.
ALTER TABLE gifts_catalog
  ADD COLUMN IF NOT EXISTS is_custom     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS description   TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS video_url     TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS duration_ms   INTEGER CHECK (duration_ms IS NULL OR duration_ms BETWEEN 1000 AND 15000),
  ADD COLUMN IF NOT EXISTS created_by    BIGINT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at    TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_gifts_custom ON gifts_catalog(is_custom, active) WHERE deleted_at IS NULL;
