-- First-account-only welcome bonus (500,000 Diamonds). One row per device / e-mail / phone that already received it.
-- No FK on purpose: the claim must survive account deletion so a person cannot get the bonus twice.
CREATE TABLE IF NOT EXISTS signup_bonus_claims (
  claim_key  TEXT PRIMARY KEY,
  user_id    BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Everyone who already has an account has had their welcome bonus: lock their e-mail / phone so re-creating an account cannot pay it again.
INSERT INTO signup_bonus_claims(claim_key, user_id)
  SELECT 'email:' || lower(email), id FROM users WHERE email IS NOT NULL
  ON CONFLICT (claim_key) DO NOTHING;
INSERT INTO signup_bonus_claims(claim_key, user_id)
  SELECT 'mobile:' || mobile, id FROM users WHERE mobile IS NOT NULL
  ON CONFLICT (claim_key) DO NOTHING;
-- Existing accounts without a picture get the default cat icon (a DP-banned account keeps no picture until its ban is handled).
UPDATE users SET photo_url = '/assets/default-avatar.webp' WHERE photo_url IS NULL AND dp_banned = false;
UPDATE users SET photo_url = '/assets/banned-avatar.webp' WHERE photo_url IS NULL AND dp_banned = true;
