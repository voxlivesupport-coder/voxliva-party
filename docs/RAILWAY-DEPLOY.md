# Railway deployment guide

## Services

1. Create a Railway project from the VoxLiva GitHub repository.
2. Add a PostgreSQL service and connect `DATABASE_URL` to the web service.
3. Add a Redis service for Socket.IO cross-instance broadcast and future shared state. Set `REDIS_URL` from Railway's private networking reference.
4. Deploy the Node web service with Node 20+.
5. Set a public HTTPS domain and `PUBLIC_ORIGIN` / `CORS_ORIGINS`.
6. Set `APP_SERVER_URL` for Android builds to the same HTTPS domain.

## Variables

At minimum set `NODE_ENV=production`, a strong random `JWT_SECRET`, `DATABASE_URL`, `PORT` (Railway injects this), `DATABASE_SSL` as required by the provider, `CORS_ORIGINS`, and all required Firebase / LiveKit / SMS variables if those features are enabled. See root `.env.example` for the full variable inventory. Never add secrets to GitHub source or the Android bundle.

For Firebase, configure Admin service-account credentials and the matching public web config. For LiveKit, configure `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and webhook delivery to `/api/webhooks/livekit`. For self-hosted TURN, configure coturn separately. SMS requires a real provider. FCM requires Firebase messaging credentials and device token registration (FCM delivery is not fully implemented in this revision).

## Deploy / health

`railway.json` runs `node scripts/migrate.js` before starting the server; a migration failure prevents startup. `AUTO_MIGRATE=false` is set for the subsequent server process to avoid running the migration runner twice. Railway health check is `/health`; use `/ready` for database readiness. `/ready` verifies PostgreSQL connectivity, not LiveKit, Firebase, Redis or FCM readiness.

## Upload persistence

The current upload implementation uses local disk. Configure a Railway Volume mounted at `/data` and set `UPLOAD_DIR=/data/uploads` for a single web instance. This is not an S3/R2 adapter and does not solve multi-instance shared storage. Do not run multiple instances that each have separate local upload disks and expect consistent asset delivery.

## Backups

Use Railway's PostgreSQL backup/snapshot feature and also run the repository `scripts/backup-db.sh` from a trusted scheduled job with `pg_dump` installed. Back up upload volume contents separately. Perform a restore rehearsal into a staging database using `docs/BACKUP-RESTORE.md` before production rollout.

## Scaling warning

Redis adapter currently fans out Socket.IO broadcasts, but room presence, rate-limit state, and game-round ownership are not fully Redis-backed. Run one application instance until the Redis/multi-instance phase is completed and load-tested. Keep Teen Patti/Fruit Wheel round schedulers enabled on one instance only.

## Status

Railway configuration and deployment instructions are present. A live Railway deploy, database migration run, backup/restore, persistent-volume test, multi-instance presence test and production health verification are **NOT VERIFIED** in this environment.
