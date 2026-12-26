# PostgreSQL and Redis setup

## PostgreSQL

PostgreSQL 13+ is required (`pgcrypto` extension is used). Set `DATABASE_URL`; for managed providers configure `DATABASE_SSL=true` only when the provider requires TLS with certificate verification. Migrations run before server startup. A migration error now prevents the process from accepting traffic.

For migration verification, create a brand-new disposable database whose name contains `test` or `verify`, then run:

```bash
VOX_MIGRATION_VERIFY_DATABASE_URL='postgres://.../voxliva_verify' npm run verify:migrations
```

The script refuses a database that already has `public.users` or `public.schema_migrations`. It runs the migration runner twice (first applies all migrations; second must apply zero), then checks core tables, foreign keys, indexes and wallet/email constraints. It does not drop the database. This verification script has not been run here because no PostgreSQL service is available.

## Redis (optional, single-instance fallback)

Set `REDIS_URL` to enable the Socket.IO Redis adapter. If omitted, the app uses local Socket.IO delivery and logs the configured warning. When configured, Redis client errors are logged and reconnect is attempted; the app continues with local delivery while Redis is unavailable. On shutdown the Redis clients are closed.

Railway steps: add a Redis service to the project, copy its private `REDIS_URL` reference into the web service variables, deploy, and confirm `Redis publisher ready` plus `Redis subscriber ready` in logs.

## Important multi-instance limitation

The Redis adapter only fans out Socket.IO broadcasts. Room presence maps, seat state caches, active-frame caches, several rate limiters and game round ownership are not fully Redis-backed. The two-instance shared-presence/broadcast acceptance test is not complete. Until that phase is implemented and tested, run one VoxLiva web instance. Keep game schedulers enabled on one instance only.

## Termux local setup

```bash
pkg install postgresql
# Create a database/user, then set DATABASE_URL in .env
npm install
npm run migrate
npm test
npm run reconcile:wallet
```

For managed Postgres, use provider TLS settings and keep database credentials server-side only.

## Real PostgreSQL wallet concurrency test

Create a disposable database whose name contains `test` or `verify`, then run:

```bash
VOX_WALLET_TEST_DATABASE_URL='postgres://.../voxliva_test' npm run test:wallet-concurrency
```

This applies migrations, creates a dedicated test admin/wallet row (retained in the disposable DB), fires 100 concurrent 1-Diamond debits against a 50-Diamond balance through the actual wallet service + PostgreSQL store, checks the ledger sum, then verifies an admin-adjust idempotency replay. It must never be run against production. It has not been run in this environment.
