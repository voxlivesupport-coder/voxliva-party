-- 905: persist verified Google email for account de-duplication and native/web sign-in parity.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_ci ON users (lower(email)) WHERE email IS NOT NULL;
-- Rollback note: DROP INDEX IF EXISTS uq_users_email_ci; ALTER TABLE users DROP COLUMN IF EXISTS email;
