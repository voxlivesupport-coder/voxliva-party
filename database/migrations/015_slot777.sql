-- Lucky777 (Classic Slot 5 Lines): server-run spins use the existing wallet_ledger (kinds slot777_bet / slot777_win).
-- Additive only: one index so the daily ranking / pool queries by kind+time stay fast. No table or row is changed.
CREATE INDEX IF NOT EXISTS idx_ledger_kind_created ON wallet_ledger(kind, created_at);
