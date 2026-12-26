# Production deployment (Railway) — and backup / rollback

1. Push the project to a private Git repo (never commit `.env`). Create a Railway project from the repo; add the **PostgreSQL** plugin.
2. Variables: `DATABASE_URL` (reference the plugin), `DATABASE_SSL=true` if required, `JWT_SECRET`, `NODE_ENV=production`, `CORS_ORIGINS`, LiveKit/TURN, SMS/Firebase as needed, `ADMIN_PUBLIC_IDS`, `AUTH_ALLOW_DEVICE_ACCOUNTS=false` once real sign-in works.
3. Attach a **Volume** and set `UPLOAD_DIR` to its mount path (profile photos).
4. `railway.json` runs `node scripts/migrate.js && node server.js`; health check path `/health`; readiness `/ready`. Keep **one instance**.
5. After deploy run `npm run test:integration` once against a *test* database (never production) and `npm run healthcheck https://your-app` (pass the URL as argument).
Graceful shutdown: SIGTERM stops round loops, closes the server, closes the DB pool (10 s hard limit).

Backup / restore: `pg_dump --format=custom "$DATABASE_URL" > voxliva.dump` / `pg_restore --clean --if-exists -d "$DATABASE_URL" voxliva.dump`; also back up the uploads volume. Use the provider's automatic backups too. Test a restore before launch.
Rollback: redeploy the previous Railway release. Migrations are forward-only; take a `pg_dump` before any deploy that adds a migration and restore it if the migration must be undone.
