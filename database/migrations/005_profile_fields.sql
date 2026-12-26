-- Onboarding fields collected by the VoxLiva UI. Age gate (>= 13) is enforced by the API; birthday is never returned publicly.
ALTER TABLE users ADD COLUMN birthday DATE;
ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('male','female'));
