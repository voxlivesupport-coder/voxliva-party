# VoxLiva test report — 2026-12-18

## Verified local commands

| Command | Result |
|---|---|
| `npm run check` | **VERIFIED** — `Syntax OK` |
| `npm run build` | **VERIFIED** — frontend build generated `public/index.html` with 199 patches (8,667,986 bytes); UI baseline matched |
| `npm run verify:ui` | **VERIFIED** — `UI markup/CSS matches the approved baseline (2026-12-14T13:03:00.343Z)` |
| `npm test` | **VERIFIED** — 503 tests, 503 pass, 0 fail, 0 skipped; 20.8 seconds |
| `node --check scripts/reconcile-wallet.js` | **VERIFIED** — syntax passed |
| `node --check scripts/verify-migrations.js` | **VERIFIED** — syntax passed |
| `node --check scripts/test-wallet-concurrency.js` | **VERIFIED** — syntax passed |
| `node --check scripts/test-seat-concurrency.js` | **VERIFIED** — syntax passed |
| `bash -n android-app/prepare-android.sh android-app/build-apk.sh android-app/configure-signing.sh` | **VERIFIED** — shell syntax passed |
| Parse `.github/workflows/android-build.yml` with PyYAML | **VERIFIED** — YAML parsed; jobs `debug-apk`, `release-apk`, `release-aab` present |

## Not run / not verified

- `npm install` — did not complete in the execution environment; no `node_modules` or lockfile was produced.
- `npm audit` — not run (dependency tree/lockfile unavailable).
- PostgreSQL migration verification, wallet reconciliation, 100-way wallet concurrency and seat concurrency — scripts added; no PostgreSQL service available.
- Redis two-instance presence/broadcast/rate-limit tests — no Redis service available.
- Firebase Admin real project, Google OAuth/native Android account picker — no project credentials or `google-services.json`.
- LiveKit webhook from a real server, TURN allocation, multi-device voice/reconnect — no LiveKit/TURN server or real devices.
- Browser E2E / Playwright — not run.
- Android Gradle debug APK, signed release APK, AAB — not built; Android SDK/Gradle execution unavailable.
- Railway deploy, backup/restore rehearsal, k6/Artillery/LiveKit load tests — not run.

The passing 503 tests are unit-level and mocked/in-memory where indicated by the tests. They are not proof of real PostgreSQL, Redis, Firebase, LiveKit, Android or production behavior.
