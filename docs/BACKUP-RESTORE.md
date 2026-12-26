# Backup and restore

## What to back up
1. PostgreSQL (all users, wallets, ledger, rooms, messages) — **the authoritative data**.
2. Uploaded files (`UPLOAD_DIR`, default `storage/uploads`) — profile/room photos. With `STORAGE_DRIVER=s3` use the bucket's own versioning instead.
3. `.env` — keep it in a password manager, never in git.

## Backup
```
sh scripts/backup-db.sh            # writes backups/voxliva-<UTC time>.dump (+ uploads-<time>.tar.gz)
```
Requires `pg_dump` (Termux: `pkg install postgresql`; managed Postgres: use the provider's snapshots too, e.g. Railway backups).
Schedule it (cron / Railway cron job) and copy files off the device. Test a restore at least once.

## Restore (destructive)
```
sh scripts/restore-db.sh backups/voxliva-<time>.dump --yes [backups/uploads-<time>.tar.gz]
npm run migrate
```
The script refuses to run without `--yes`. Restore into an empty/staging database first when unsure.

## Rollback of a deployment
1. Redeploy the previous release (Railway: Deployments -> previous -> Redeploy).
2. Migrations are forward-only. If a new migration must be undone, restore the backup taken **before** the deploy.

## Status
Scripts are syntax-checked and their argument guards tested in the build sandbox. **UNVERIFIED**: an actual dump/restore (no PostgreSQL here) — do a trial run on a networked machine.
