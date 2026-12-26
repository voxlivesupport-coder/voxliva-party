-- SVIP-screen privacy toggles (server-enforced). Defaults: all off.
ALTER TABLE users
  ADD COLUMN hide_visitor_records BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN avoid_disturbing     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN hide_online_status   BOOLEAN NOT NULL DEFAULT false;
