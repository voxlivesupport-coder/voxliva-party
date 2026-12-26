-- Rollback for 913 (the migration only added an index).
DROP INDEX IF EXISTS idx_ledger_kind_time;
DELETE FROM schema_migrations WHERE name = '913_game_ledger_indexes.sql';
