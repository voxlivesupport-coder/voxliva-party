# Production checklist (tick every box with evidence before declaring PRODUCTION READY)

## Must be true before first traffic
- [ ] `JWT_SECRET` >= 32 random chars; `DATABASE_URL` points to production (never a `*test*` database).
- [ ] `REQUIRE_REDIS=true`, `REDIS_URL` set (mandatory when running more than one app instance).
- [ ] `TOTP_ENC_KEY` = 64 hex chars (`openssl rand -hex 32`), `REQUIRE_ADMIN_TOTP=true`; every finance/super admin enrolled (`POST /api/admin/totp/begin` then `/confirm`).
- [ ] `RECHARGE_PROOF_DIR` is on persistent private storage, NOT inside `UPLOAD_DIR`, NOT web-served; backed up.
- [ ] Owner decision recorded: diamonds-per-rupee rate (`RECHARGE_DIAMONDS_PER_INR`, or reviewer enters per approval).
- [ ] `ADMIN_PUBLIC_IDS` lists owners only (they re-promote to Super Admin at login).
- [ ] FCM: `FIREBASE_PROJECT_ID` + service-account credentials set; `google-services.json` for the Android build supplied outside git.
- [ ] LiveKit and TURN credentials set (see deployment guide).

## Verification that has NOT yet been done (run and attach output)
- [ ] `npm run verify:migrations` on an EMPTY test database; then an upgrade test on a copy of production data (906-909 are new).
- [ ] `npm run test:integration`, `test:recharge-integration`, `test:wallet-concurrency`, `test:seat-concurrency` against a `*test*` PostgreSQL.
- [ ] `npm run test:redis-integration` against a disposable Redis (db 15).
- [ ] `npm run test:e2e` passes (currently FAILS on the original too).
- [ ] `npm install` produces `package-lock.json` (commit it); `npm audit --omit=dev` shows no critical/high.
- [ ] Two app instances behind a load balancer: rate limit is shared; only one runs the game engines (`[leader]` log lines); kill the leader and confirm failover and round recovery.
- [ ] Real FCM delivery to a physical Android device; invalid-token cleanup observed.
- [ ] Android release APK/AAB built, signed with your keystore, installed, voice tested on device (NOT DONE: no Android work in this pass).
- [ ] LiveKit room join + TURN relay test from a restrictive network.
- [ ] Backup and RESTORE drill performed; rollback rehearsed.
- [ ] Manual UPI drill on staging: submit -> proof -> approve -> wallet credit; reject; duplicate UTR; reconciliation endpoint clean.

## Not implemented (do not assume)
Full Content Security Policy, S3/R2 storage adapter, Teen Patti seat request/approval features, Android foreground voice service / audio focus / Bluetooth routing, Android deep-link manifest wiring for `voxliva://`, lockfile, dependency audit.
