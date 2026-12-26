CREATE TABLE cp_relations (
  id BIGSERIAL PRIMARY KEY,
  user_a BIGINT NOT NULL REFERENCES users(id), user_b BIGINT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','ended')),
  fee BIGINT NOT NULL, invited_at TIMESTAMPTZ NOT NULL DEFAULT now(), bonded_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
  mic_exp BIGINT NOT NULL DEFAULT 0, mic_seconds INT NOT NULL DEFAULT 0, exp_day TEXT, day_exp INT NOT NULL DEFAULT 0,
  CHECK (user_a <> user_b)
);
CREATE UNIQUE INDEX uq_cp_pair ON cp_relations(LEAST(user_a,user_b), GREATEST(user_a,user_b)) WHERE status IN ('pending','active');
