-- Worn medals (up to 10 medal ids shown on the profile). Ownership is derived from gifted/received totals
-- by the UI rules; the server stores only the wearer's selection (validated format + max 10).
ALTER TABLE users ADD COLUMN worn_medals JSONB NOT NULL DEFAULT '[]'::jsonb;
