-- PK battles: durable record of every battle + one row per verified gift-transaction that was scored.
-- UNIQUE(gift_tx_id) makes it impossible to count the same gift transaction twice (even across restarts / retries).
CREATE TABLE IF NOT EXISTS pk_battles (
  id          BIGSERIAL PRIMARY KEY,
  room_id     BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  started_by  BIGINT REFERENCES users(id),
  mins        SMALLINT NOT NULL CHECK (mins IN (5,10,15,20)),
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at     TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ,
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','finished')),
  team1_score BIGINT NOT NULL DEFAULT 0,
  team2_score BIGINT NOT NULL DEFAULT 0,
  winner      SMALLINT CHECK (winner IN (-1,0,1))  -- 0 = Team 1, 1 = Team 2, -1 = draw
);
CREATE UNIQUE INDEX IF NOT EXISTS pk_one_running_per_room ON pk_battles(room_id) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS pk_battles_room ON pk_battles(room_id, id DESC);

CREATE TABLE IF NOT EXISTS pk_gift_scores (
  id          BIGSERIAL PRIMARY KEY,
  battle_id   BIGINT NOT NULL REFERENCES pk_battles(id) ON DELETE CASCADE,
  gift_tx_id  UUID NOT NULL UNIQUE REFERENCES gift_transactions(id),
  sender_id   BIGINT NOT NULL REFERENCES users(id),
  receiver_id BIGINT NOT NULL REFERENCES users(id),
  seat_index  SMALLINT NOT NULL CHECK (seat_index BETWEEN 0 AND 7),
  team        SMALLINT NOT NULL CHECK (team IN (0,1)),
  diamonds    BIGINT NOT NULL CHECK (diamonds > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pk_gift_scores_battle ON pk_gift_scores(battle_id);
