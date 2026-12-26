-- Self gifting is allowed: drop the old rule that the sender and the receiver must differ.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'gift_transactions'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%sender_id <> receiver_id%'
  LOOP
    EXECUTE format('ALTER TABLE gift_transactions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
