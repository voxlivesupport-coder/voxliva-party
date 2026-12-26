# VoxLiva production deployment guide

> Status: written from the source. Steps marked **(unverified)** have not been executed in a real environment (see `VoxLiva-TEST-REPORT.md`).

## 1. Environment
Copy `.env.example` to your host's secret store (never commit `.env`). Required: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (>=32 chars). Added/changed this pass:

| Variable | Purpose |
|---|---|
| `REDIS_URL`, `REQUIRE_REDIS=true` | Shared rate limits, game-engine leader lease, Socket.IO adapter. With `REQUIRE_REDIS=true` an unreachable Redis aborts startup. **Mandatory with >1 instance.** |
| `REDIS_COMMAND_TIMEOUT_MS` (1000), `REDIS_CONNECT_TIMEOUT_MS` (5000) | Bounds every Redis call. |
| `RATE_LIMIT_FAIL_MODE` (`closed`\|`open`) | HTTP limiter behaviour if Redis is down (default closed = 503). Login/OTP/PIN limiters are always closed. |
| `REQUIRE_ADMIN_TOTP=true`, `TOTP_ENC_KEY` (64 hex) | Authenticator code required (`X-Step-Up-Code` header) for wallet adjust, recharge approve/reject, staff role changes, seller balance adjust, salary release. |
| `RECHARGE_PROOF_DIR`, `RECHARGE_MIN_INR`, `RECHARGE_MAX_INR`, `RECHARGE_MAX_PENDING`, `RECHARGE_REQUIRE_PROOF`, `RECHARGE_DIAMONDS_PER_INR` | Manual UPI recharge. Leave the rate unset unless the owner defines one. |
| `SIGNUP_DIAMONDS` (default 500,000, first account of a device/e-mail/phone only), `RACING_*` | Unchanged owner-approved business rules. |

## 2. PostgreSQL
1. Create the database and a least-privilege role. 2. Take a backup first (`pg_dump -Fc`). 3. Migrations run automatically at start (`AUTO_MIGRATE`) or `npm run migrate`. New: `906_admin_roles`, `907_recharge_requests`, `908_device_tokens`, `909_admin_totp`. All use `IF NOT EXISTS`/guarded DDL. **027 is an intentional gap: do not add a file.** 4. Verify on a `*test*` database first: `VOX_TEST_DATABASE_URL=... npm run verify:migrations` and `npm run test:recharge-integration` **(unverified)**.

## 3. Redis
Any Redis >= 6 (single node; locks are single-node `SET NX PX`, not Redlock). Enable persistence if you want leader fencing counters to survive restarts (not required for correctness). Set `maxmemory-policy noeviction` or `volatile-lru` (limiter keys carry TTLs). Verify: `REDIS_TEST_URL=redis://host:6379/15 npm run test:redis-integration` **(unverified: the Lua has never run)**.
Game engines: with Redis, instances elect one leader (`game-engines` lease, 15 s TTL, renewed every 5 s); the leader starts Teen Patti/Fruit Wheel and resumes from persisted round state; on loss/stop the engines stop. Without Redis the engines start on every instance: **single instance only**. `TEENPATTI_ENABLED=false` still disables them on an instance.

## 4. Manual UPI recharge (operations)
There is **no payment-provider integration and no automatic verification.** Flow: user `POST /api/recharge {amountInr, utr}` -> `PUT /api/recharge/:ref/proof` (image) -> Finance Admin lists `GET /api/admin/recharge?status=pending`, opens the proof (`/api/admin/recharge/:ref/proof`), **checks the UTR and amount in the real bank/UPI statement**, then `POST .../approve {diamonds}` or `.../reject {reason}`. Approval credits the wallet exactly once (ledger key `recharge:<id>`); a reviewer cannot review their own request; duplicate live UTRs are refused. Daily: `GET /api/admin/recharge/reconcile` must return `ok:true`. Reversing an approved recharge = an audited wallet adjustment (ledger is append-only). Proofs live in `RECHARGE_PROOF_DIR` (private; include in backups). Use a staging database and test amounts, never live accounts, for drills.

## 5. Admin roles and TOTP
Roles: `super_admin`, `admin`, `finance_admin`, `moderator`, `support_agent`, `game_manager`, `auditor`. Existing admins remain Super Admin. Assign with `POST /api/admin/staff/:publicId/role {role|"none", reason}` (Super Admin only, needs TOTP when enabled). Enrol: `POST /api/admin/totp/begin` -> scan `otpauth` -> `POST /api/admin/totp/confirm {code}`. Lost authenticator: another Super Admin must reset (`admin_totp` row delete; no UI yet).

## 6. Firebase / push
Server: `FIREBASE_PROJECT_ID` + service-account JSON (`FIREBASE_JSON`/`FIREBASE_BASE64`/`GOOGLE_APPLICATION_CREDENTIALS`); the account's project must match or push is disabled. Clients register tokens with `POST /api/devices {token, platform, deviceId, appVersion}`, remove with `DELETE /api/devices {token}`. Payloads are fixed templates (never message text/names/amounts); deep links limited to `voxliva://(room|dm|wallet|profile)[/id]`. **The Android app side (token fetch, channels, deep-link intent filters) was not implemented or verified in this pass.**

## 7. LiveKit / TURN / S3-R2 / Android
Unchanged from the existing docs (`docs/`); not re-verified. S3/R2 storage adapter: **not implemented** (`STORAGE_DRIVER=local` only; use a persistent volume). Android: **no work done this pass**; follow `android-app/*.sh` and keep keystore/passwords/`google-services.json` out of git.

## 8. Build and deploy
`npm ci` (needs a committed `package-lock.json`: **none exists yet** -> run `npm install` once online and commit it), `npm run build`, `npm test`, start with `node server.js` behind TLS and a load balancer. Health: `GET /health` (existing). Post-deploy: log shows `[redis] ready`, `[leader] ... fence N` on exactly one instance, `[migrate] ...up to date`; log in; `GET /api/admin/recharge/reconcile`.

## 9. Backup, restore, rollback
Backup: `pg_dump -Fc` + `RECHARGE_PROOF_DIR` + `UPLOAD_DIR`. Restore into a scratch database and run `npm run reconcile:wallet` (existing script) **(unverified)**. Rollback: redeploy previous build; new tables are additive and ignored by old code; per-migration rollback notes are in each SQL file (never drop `wallet_ledger`).
