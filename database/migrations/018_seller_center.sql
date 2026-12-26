-- Seller Center: prepaid Diamond balance per seller. Additive only; the older commission columns/tables stay untouched.
ALTER TABLE seller_accounts
  ADD COLUMN IF NOT EXISTS seller_code TEXT,
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS balance BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS diamonds_per_100 BIGINT NOT NULL DEFAULT 1000000,
  ADD COLUMN IF NOT EXISTS total_recharged_diamonds BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_recharge_count BIGINT NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='seller_balance_nonneg') THEN
    ALTER TABLE seller_accounts ADD CONSTRAINT seller_balance_nonneg CHECK (balance >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='seller_rate_pos') THEN
    ALTER TABLE seller_accounts ADD CONSTRAINT seller_rate_pos CHECK (diamonds_per_100 > 0);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_seller_code ON seller_accounts(seller_code) WHERE seller_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS seller_ledger (
  id BIGSERIAL PRIMARY KEY,
  seller_id BIGINT NOT NULL REFERENCES seller_accounts(id),
  delta BIGINT NOT NULL CHECK (delta <> 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('initial','admin_add','admin_deduct','recharge')),
  ref_id TEXT,
  note TEXT,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seller_ledger_seller ON seller_ledger(seller_id, id DESC);

CREATE TABLE IF NOT EXISTS seller_recharges (
  id BIGSERIAL PRIMARY KEY,
  seller_id BIGINT NOT NULL REFERENCES seller_accounts(id),
  target_user_id BIGINT NOT NULL REFERENCES users(id),
  amount_bdt BIGINT NOT NULL CHECK (amount_bdt > 0),
  diamonds_per_100 BIGINT NOT NULL CHECK (diamonds_per_100 > 0),
  diamonds BIGINT NOT NULL CHECK (diamonds > 0),
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_seller_recharges_seller ON seller_recharges(seller_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_seller_recharges_target ON seller_recharges(target_user_id, seller_id);
