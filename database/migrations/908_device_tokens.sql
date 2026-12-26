-- 908: push-notification device registry + delivery tracking. A token belongs to exactly one account at a time (re-registering on a shared device moves it).
CREATE TABLE IF NOT EXISTS device_tokens (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token        TEXT        NOT NULL UNIQUE CHECK (length(token) BETWEEN 20 AND 4096),
  platform     TEXT        NOT NULL CHECK (platform IN ('android','ios','web')),
  device_id    TEXT,
  app_version  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id, last_seen_at DESC);
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id        BIGSERIAL PRIMARY KEY,
  user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      TEXT   NOT NULL,
  sent      INT    NOT NULL DEFAULT 0,
  failed    INT    NOT NULL DEFAULT 0,
  invalid   INT    NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notif_deliveries_user ON notification_deliveries(user_id, id DESC);
-- Rollback note: DROP TABLE notification_deliveries; DROP TABLE device_tokens;
