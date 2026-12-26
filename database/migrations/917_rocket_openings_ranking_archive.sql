-- Additive only.
CREATE TABLE rocket_openings (
  room_id BIGINT NOT NULL REFERENCES rooms(id),
  opening_no INTEGER NOT NULL CHECK (opening_no > 0),
  user_id BIGINT NOT NULL REFERENCES users(id),
  price BIGINT NOT NULL CHECK (price > 0),
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, opening_no),
  UNIQUE (user_id, idempotency_key)
);
CREATE TABLE ranking_archive (
  id BIGSERIAL PRIMARY KEY,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily','weekly','monthly')),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL,
  finalized_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period_type, period_start)
);
CREATE TABLE ranking_archive_rows (
  archive_id BIGINT NOT NULL REFERENCES ranking_archive(id),
  board TEXT NOT NULL CHECK (board IN ('honor','charm','room')),
  entity_id BIGINT NOT NULL,
  amount BIGINT NOT NULL,
  rank INTEGER NOT NULL,
  PRIMARY KEY (archive_id, board, entity_id)
);
