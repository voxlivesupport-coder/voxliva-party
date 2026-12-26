-- 909: TOTP seeds for admin step-up. secret_enc is AES-256-GCM ciphertext (key in env TOTP_ENC_KEY, never in the database).
CREATE TABLE IF NOT EXISTS admin_totp (
  user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_enc TEXT        NOT NULL,
  enabled    BOOLEAN     NOT NULL DEFAULT false,
  last_step  BIGINT      NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  enabled_at TIMESTAMPTZ
);
-- Rollback note: DROP TABLE admin_totp;
