-- SIP: independent automatic membership. Additive only; existing SBIP and wallet tables remain untouched.
CREATE TABLE IF NOT EXISTS sip_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  validity_days INTEGER NOT NULL DEFAULT 30 CHECK (validity_days BETWEEN 1 AND 3650),
  renewal_policy TEXT NOT NULL DEFAULT 'manual' CHECK (renewal_policy IN ('manual','on_eligible_recharge')),
  updated_by BIGINT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO sip_settings(singleton) VALUES(TRUE) ON CONFLICT(singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS sip_levels (
  level SMALLINT PRIMARY KEY CHECK (level BETWEEN 1 AND 8),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  threshold_diamonds BIGINT NOT NULL CHECK (threshold_diamonds > 0),
  tag_name TEXT NOT NULL,
  username_color TEXT NOT NULL,
  animation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  badge_asset TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO sip_levels(level, threshold_diamonds, tag_name, username_color, badge_asset) VALUES
 (1,20000000,'SIP 1','#F4B52B','/assets/sip-badges/sip-1.png'),
 (2,40000000,'SIP 2','#35B9FF','/assets/sip-badges/sip-2.png'),
 (3,120000000,'SIP 3','#27C8FF','/assets/sip-badges/sip-3.png'),
 (4,240000000,'SIP 4','#B75CFF','/assets/sip-badges/sip-4.png'),
 (5,480000000,'SIP 5','#F4B52B','/assets/sip-badges/sip-5.png'),
 (6,960000000,'SIP 6','#F4B52B','/assets/sip-badges/sip-6.png'),
 (7,1920000000,'SIP 7','#D65CFF','/assets/sip-badges/sip-7.png'),
 (8,3840000000,'SIP 8','#45D9FF',NULL)
ON CONFLICT(level) DO NOTHING;

CREATE TABLE IF NOT EXISTS sip_recharge_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('seller','online')),
  source_id TEXT NOT NULL,
  diamonds_delta BIGINT NOT NULL CHECK (diamonds_delta <> 0),
  amount_units BIGINT NOT NULL CHECK (amount_units > 0),
  eligibility_diamonds BIGINT NOT NULL CHECK (eligibility_diamonds > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source_type, source_id)
);
CREATE INDEX IF NOT EXISTS idx_sip_recharge_user ON sip_recharge_ledger(user_id, created_at DESC);

-- Backfill existing credited seller and online recharge records without changing wallets.
INSERT INTO sip_recharge_ledger(user_id, source_type, source_id, diamonds_delta, amount_units, eligibility_diamonds, created_at)
SELECT target_user_id, 'seller', id::text, diamonds, amount_bdt, amount_bdt*10000, created_at FROM seller_recharges
ON CONFLICT(source_type, source_id) DO NOTHING;
INSERT INTO sip_recharge_ledger(user_id, source_type, source_id, diamonds_delta, amount_units, eligibility_diamonds, created_at)
SELECT user_id, 'online', id::text, diamonds, amount_inr, amount_inr*10000, COALESCE(reviewed_at, created_at)
FROM recharge_requests WHERE status='approved' AND diamonds IS NOT NULL
ON CONFLICT(source_type, source_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sip_memberships (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level SMALLINT NOT NULL REFERENCES sip_levels(level),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  eligible_diamonds BIGINT NOT NULL DEFAULT 0 CHECK (eligible_diamonds >= 0),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sip_membership_active ON sip_memberships(status, expires_at);

CREATE TABLE IF NOT EXISTS sip_membership_history (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_level SMALLINT,
  new_level SMALLINT,
  action TEXT NOT NULL CHECK (action IN ('activated','upgraded','expired','revoked','renewed','recalculated')),
  eligible_diamonds BIGINT NOT NULL,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  actor_id BIGINT REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sip_history_user ON sip_membership_history(user_id, id DESC);

CREATE TABLE IF NOT EXISTS sip_admin_audit (
  id BIGSERIAL PRIMARY KEY,
  admin_id BIGINT NOT NULL REFERENCES users(id),
  target_user_id BIGINT REFERENCES users(id),
  action TEXT NOT NULL,
  previous_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  new_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A verified payment refund reduces SIP eligibility only; it never edits the immutable Diamond wallet ledger.
CREATE TABLE IF NOT EXISTS sip_recharge_refunds (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('seller','online')),
  source_id TEXT NOT NULL,
  amount_units BIGINT NOT NULL CHECK (amount_units > 0),
  reference TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL,
  actor_id BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sip_refunds_user ON sip_recharge_refunds(user_id, created_at DESC);
