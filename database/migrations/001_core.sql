-- VoxLiva core schema. Wallet balances are server-authoritative with an append-only ledger.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  public_id     TEXT NOT NULL UNIQUE,                 -- user-visible VoxLiva ID
  username      TEXT UNIQUE,
  display_name  TEXT NOT NULL DEFAULT '',
  mobile        TEXT UNIQUE,
  firebase_uid  TEXT UNIQUE,
  password_hash TEXT,
  country_code  TEXT,
  photo_url     TEXT,
  bio           TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  banned        BOOLEAN NOT NULL DEFAULT false,
  level         INTEGER NOT NULL DEFAULT 1,
  xp            BIGINT NOT NULL DEFAULT 0,
  last_seen_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_display_lower ON users (lower(display_name) text_pattern_ops);
CREATE INDEX idx_users_username_lower ON users (lower(username) text_pattern_ops);

CREATE TABLE refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  device      TEXT,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_user ON refresh_tokens(user_id);

CREATE TABLE otp_codes (
  id            BIGSERIAL PRIMARY KEY,
  mobile        TEXT NOT NULL,
  code_hash     TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  expires_at    TIMESTAMPTZ NOT NULL,
  consumed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_otp_mobile ON otp_codes(mobile, created_at DESC);

CREATE TABLE follows (
  follower_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX idx_follows_followee ON follows(followee_id);

CREATE TABLE profile_visits (
  id          BIGSERIAL PRIMARY KEY,
  visitor_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visited_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_visits_visited ON profile_visits(visited_id, created_at DESC);

CREATE TABLE rooms (
  id            BIGSERIAL PRIMARY KEY,
  public_id     TEXT NOT NULL UNIQUE,
  owner_id      BIGINT NOT NULL REFERENCES users(id),
  name          TEXT NOT NULL,
  announcement  TEXT NOT NULL DEFAULT '',
  photo_url     TEXT,
  badge         TEXT NOT NULL DEFAULT '18',
  theme         TEXT NOT NULL DEFAULT 'castle',
  is_locked     BOOLEAN NOT NULL DEFAULT false,
  password_hash TEXT,
  closed_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_rooms_owner ON rooms(owner_id);
CREATE INDEX idx_rooms_name_lower ON rooms (lower(name) text_pattern_ops);

CREATE TABLE room_admins (
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE room_seats (
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  seat_index SMALLINT NOT NULL CHECK (seat_index BETWEEN 0 AND 7),
  locked     BOOLEAN NOT NULL DEFAULT false,
  muted      BOOLEAN NOT NULL DEFAULT false,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (room_id, seat_index)
);
CREATE UNIQUE INDEX uq_room_seat_user ON room_seats(room_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE room_messages (
  id         BIGSERIAL PRIMARY KEY,
  room_id    BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_id  BIGINT NOT NULL REFERENCES users(id),
  kind       TEXT NOT NULL DEFAULT 'text',
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_room_messages ON room_messages(room_id, id DESC);

CREATE TABLE dm_messages (
  id           BIGSERIAL PRIMARY KEY,
  sender_id    BIGINT NOT NULL REFERENCES users(id),
  receiver_id  BIGINT NOT NULL REFERENCES users(id),
  body         TEXT NOT NULL,
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dm_pair ON dm_messages(LEAST(sender_id,receiver_id), GREATEST(sender_id,receiver_id), id DESC);

-- ---------- Wallet (server authoritative) ----------
CREATE TABLE wallets (
  user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  diamonds   BIGINT NOT NULL DEFAULT 0 CHECK (diamonds >= 0),
  beans      BIGINT NOT NULL DEFAULT 0 CHECK (beans >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE wallet_ledger (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  currency        TEXT NOT NULL CHECK (currency IN ('diamonds','beans')),
  delta           BIGINT NOT NULL CHECK (delta <> 0),
  balance_after   BIGINT NOT NULL CHECK (balance_after >= 0),
  kind            TEXT NOT NULL,
  ref_type        TEXT,
  ref_id          TEXT,
  idempotency_key TEXT,
  meta            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_user ON wallet_ledger(user_id, id DESC);
CREATE UNIQUE INDEX uq_ledger_idem ON wallet_ledger(user_id, currency, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE gifts_catalog (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'gifts',
  diamond_cost BIGINT NOT NULL CHECK (diamond_cost > 0),
  bean_reward  BIGINT NOT NULL DEFAULT 0 CHECK (bean_reward >= 0),
  active       BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE gift_transactions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id         TEXT NOT NULL REFERENCES gifts_catalog(id),
  sender_id       BIGINT NOT NULL REFERENCES users(id),
  receiver_id     BIGINT NOT NULL REFERENCES users(id),
  room_id         BIGINT REFERENCES rooms(id),
  quantity        INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 9999),
  diamonds_spent  BIGINT NOT NULL CHECK (diamonds_spent > 0),
  beans_awarded   BIGINT NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'completed',
  idempotency_key TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sender_id, idempotency_key),
  CHECK (sender_id <> receiver_id)
);
CREATE INDEX idx_gift_receiver ON gift_transactions(receiver_id, created_at DESC);

CREATE TABLE audit_log (
  id         BIGSERIAL PRIMARY KEY,
  actor_id   BIGINT REFERENCES users(id),
  action     TEXT NOT NULL,
  target     TEXT,
  details    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
