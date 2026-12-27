-- 030 reads recharge_requests and 031 reads users.email, but 907 and 905 sort after them, so an empty database could not start.
-- Same statements as 905 and 907, all IF NOT EXISTS, so this is a no-op on a database that already has them.
-- 905: persist verified Google email for account de-duplication and native/web sign-in parity.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_ci ON users (lower(email)) WHERE email IS NOT NULL;
-- Rollback note: DROP INDEX IF EXISTS uq_users_email_ci; ALTER TABLE users DROP COLUMN IF EXISTS email;

-- 907: manual UPI recharge. A user's request NEVER credits a wallet by itself; only a finance reviewer's approval does, inside one transaction
-- with the wallet ledger row (idempotency key 'recharge:<id>'). Idempotent: safe to re-run.
CREATE TABLE IF NOT EXISTS recharge_requests (
  id              BIGSERIAL PRIMARY KEY,
  public_ref      TEXT        NOT NULL UNIQUE,
  user_id         BIGINT      NOT NULL REFERENCES users(id),
  amount_inr      BIGINT      NOT NULL CHECK (amount_inr > 0),
  utr             TEXT        NOT NULL,
  utr_norm        TEXT        NOT NULL,
  proof_name      TEXT,
  status          TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  diamonds        BIGINT      CHECK (diamonds IS NULL OR diamonds > 0),
  reviewed_by     BIGINT      REFERENCES users(id),
  reviewed_at     TIMESTAMPTZ,
  decision_note   TEXT,
  idempotency_key TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'pending') = (reviewed_by IS NULL)),
  CHECK (status <> 'approved' OR diamonds IS NOT NULL)
);
-- Duplicate-UTR protection: one live (pending/approved) request per UTR across ALL users. A rejected UTR may be re-submitted (e.g. typo fixed).
CREATE UNIQUE INDEX IF NOT EXISTS uq_recharge_utr_live ON recharge_requests(utr_norm) WHERE status IN ('pending','approved');
CREATE UNIQUE INDEX IF NOT EXISTS uq_recharge_user_idem ON recharge_requests(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recharge_status_created ON recharge_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_recharge_user ON recharge_requests(user_id, id DESC);
-- Rollback note: DROP TABLE recharge_requests;  (only if no approved rows exist; ledger rows are never removed)
