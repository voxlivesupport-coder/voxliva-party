-- Additive only. Game leaderboards / records / pool total filter the ledger by kind without a user id.
CREATE INDEX IF NOT EXISTS idx_ledger_kind_time ON wallet_ledger(kind, created_at) INCLUDE (user_id, delta);
