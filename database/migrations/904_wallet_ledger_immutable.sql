-- 904: wallet ledger is append-only. Balance corrections must be compensating ledger entries.
-- Idempotent: replacing the function and trigger is safe on repeated migration runs.
CREATE OR REPLACE FUNCTION reject_wallet_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'wallet_ledger is append-only; insert a compensating entry instead'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_ledger_immutable ON wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_immutable
BEFORE UPDATE OR DELETE ON wallet_ledger
FOR EACH ROW EXECUTE FUNCTION reject_wallet_ledger_mutation();

-- Rollback note: DROP TRIGGER trg_wallet_ledger_immutable ON wallet_ledger;
--                DROP FUNCTION reject_wallet_ledger_mutation();
