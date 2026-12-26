-- Custom (vanity) IDs set from the control panel. A number stays bound to its first user for ever (never handed to a second one).
-- 8 digits are excluded: ordinary IDs are 8 digits.
CREATE TABLE special_ids (
  number TEXT PRIMARY KEY CHECK (number ~ '^[0-9]{1,12}$' AND length(number) <> 8),
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_by BIGINT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_special_ids_active_user ON special_ids(user_id) WHERE active;
