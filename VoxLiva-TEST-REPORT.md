# VoxLiva test report — 2026-12-18 (pass 3)

Environment: Node v22.23.5, npm 10.9.9, Playwright/Chromium available at /opt/npm-tools. **No network** (no `npm install`, no lockfile, no `npm audit`), **no PostgreSQL, no Redis, no LiveKit/TURN, no Firebase project, no Android SDK/JDK build tools, no device/emulator.**
Statuses: PASS / FAIL / BLOCKED (cannot run here, reason given) / NOT APPLICABLE. Nothing below is a historical number: every row was executed in this pass.

| # | Command | Status | Result |
|---|---|---|---|
| 1 | `npm run check` | PASS | `Syntax OK` |
| 2 | `npm test` (`node --test tests/*.test.js`) | PASS | **565 tests, 565 pass, 0 fail, 0 skipped** (run 3x consecutively: identical). Baseline before this work: 503. |
| 3 | `npm run build` (check + build:frontend + verify:ui) | PASS | exit 0; "UI markup/CSS matches the approved baseline" |
| 4 | `npm run verify:ui` | PASS | exit 0 |
| 5 | `npm run test:e2e` | **FAIL (pre-existing)** | `startup.e2e.js` times out clicking `#vx-next` ("element is not visible"). The **identical failure occurs on the untouched original archive**, so it is not a regression from this work. Root cause NOT investigated; the remaining three e2e files never ran because the script chains with `&&`. |
| 6 | `npm run test:integration` | BLOCKED | needs `VOX_TEST_DATABASE_URL` (PostgreSQL) |
| 7 | `npm run verify:migrations` | BLOCKED | `Cannot find module 'pg'` (dependencies not installable offline) + needs PostgreSQL |
| 8 | `npm run test:wallet-concurrency` | BLOCKED | needs `VOX_WALLET_TEST_DATABASE_URL` |
| 9 | `npm run test:seat-concurrency` | BLOCKED | needs `VOX_SEAT_TEST_DATABASE_URL` |
| 10 | `npm run test:redis-integration` | BLOCKED | needs `REDIS_TEST_URL`; this test executes the real Lua scripts |
| 11 | `npm run test:recharge-integration` | BLOCKED | needs `VOX_TEST_DATABASE_URL`; verifies migrations 906/907, recharge SQL, 30-way concurrent approval |
| 12 | `npm audit` | BLOCKED | no network and no lockfile |
| 13 | Android APK/AAB build | BLOCKED | no Android SDK/Gradle, no network; **no Android source work was done in this pass** |
| 14 | LiveKit / TURN / Firebase / device tests | BLOCKED | no infrastructure or credentials |
| 15 | Backup/restore, load test | BLOCKED | no PostgreSQL |
| 16 | Production configuration validation | PASS (unit level) | `config.validate()` is exercised by tests for REQUIRE_REDIS, REQUIRE_ADMIN_TOTP, RECHARGE_PROOF_DIR. Not run against a real production environment. |

## What the 62 new unit tests prove, and what they do not
New files: `rbac` (7), `rbacModules` (8), `recharge` (16), `redisInfra` (13), `devices` (8), `stepup` (10). Modified existing tests (assertions strengthened, never relaxed): `admin-modules`, `svgAssetRoutes` (guard identity `requireAdmin` -> "carries a named permission guard"; 403 behaviour checks unchanged).

* Service logic, authorization matrices, fail-closed behaviour, TOTP (RFC 6238 vectors), AES-GCM sealing, FCM batching/invalid-token handling: **proven** by those tests.
* Concurrency tests (20 concurrent approvals, 50 concurrent lock acquirers, 200 concurrent limiter hits) run against **in-memory doubles that serialise like row locks / Lua**. They prove the service's decision logic, **not PostgreSQL row-lock behaviour or Redis Lua execution**. The real-database/real-Redis versions exist (`tests/integration/*.js`) but were **not run**.
* The Lua scripts (`server/infra/redisLimiter.js`, `redisLock.js`) and all new SQL (migrations 906-909, `pgWalletStore` recharge methods, `pgDeviceStore`, `pgStepUpStore`, staff-role SQL) have **never been executed** against a real engine.

## Flakiness note
One run of `redisInfra.test.js` (leader-lease test) failed once; it could not be reproduced in ~120 further runs, including under CPU load (serial, parallel x6, and a stress run that was killed by the OS for resource reasons, not an assertion). Cause unknown. Treat the leader test as "passes repeatedly, one unexplained failure".
