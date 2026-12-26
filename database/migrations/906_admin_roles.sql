-- Granular admin RBAC. users.role is unchanged ('user' | 'admin'). admin_role refines an admin; NULL = legacy admin = Super Admin (no behaviour change for existing admins).
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_role TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_admin_role_valid') THEN
    ALTER TABLE users ADD CONSTRAINT users_admin_role_valid
      CHECK (admin_role IS NULL OR (role = 'admin' AND admin_role IN ('super_admin','admin','finance_admin','moderator','support_agent','game_manager','auditor')));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_users_admin_role ON users(role) WHERE role = 'admin';
