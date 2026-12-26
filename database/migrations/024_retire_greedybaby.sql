-- Retire the old GreedyBaby round state when Greedy Food Wheel replaces it.
-- Any still-open/unsettled round is refunded in Diamonds before its state is removed.
-- Historical wallet ledger rows are intentionally preserved (append-only accounting).
DO $$
DECLARE
  old_round JSONB;
  old_round_id TEXT;
  bet_row RECORD;
  current_balance BIGINT;
  next_balance BIGINT;
  refund_ledger_id BIGINT;
BEGIN
  SELECT value INTO old_round
    FROM game_state
   WHERE key = 'gb:round'
   FOR UPDATE;

  IF old_round IS NOT NULL
     AND COALESCE(old_round->>'phase', '') IN ('betting', 'settling') THEN
    old_round_id := COALESCE(old_round->>'id', 'retired');

    FOR bet_row IN
      SELECT e.key::BIGINT AS user_id,
             COALESCE(SUM(NULLIF(a.value, '')::BIGINT), 0)::BIGINT AS amount
        FROM jsonb_each(COALESCE(old_round->'bets', '{}'::JSONB)) AS e(key, value)
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::JSONB END
        ) AS a(value)
       WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = e.key::BIGINT)
       GROUP BY e.key
    LOOP
      IF bet_row.amount > 0 THEN
        INSERT INTO wallets(user_id) VALUES (bet_row.user_id)
          ON CONFLICT (user_id) DO NOTHING;
        SELECT diamonds INTO current_balance
          FROM wallets WHERE user_id = bet_row.user_id FOR UPDATE;
        next_balance := current_balance + bet_row.amount;

        INSERT INTO wallet_ledger(
          user_id, currency, delta, balance_after, kind,
          ref_type, ref_id, idempotency_key, meta
        ) VALUES (
          bet_row.user_id, 'diamonds', bet_row.amount, next_balance,
          'greedybaby_refund', 'gb_round', old_round_id,
          'gb-retire-refund:' || old_round_id || ':' || bet_row.user_id,
          jsonb_build_object('reason', 'game_retired', 'replacement', 'Greedy Food Wheel')
        )
        ON CONFLICT DO NOTHING
        RETURNING id INTO refund_ledger_id;

        IF refund_ledger_id IS NOT NULL THEN
          UPDATE wallets SET diamonds = next_balance, updated_at = now()
           WHERE user_id = bet_row.user_id;
        END IF;
        refund_ledger_id := NULL;
      END IF;
    END LOOP;
  END IF;

  DELETE FROM game_state WHERE key IN ('gb:round', 'gb:history', 'gb:meta');
END $$;
