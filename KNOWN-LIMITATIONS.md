# Known limitations — release candidate

This build is **RELEASE CANDIDATE — NOT VERIFIED ON REAL INFRASTRUCTURE**. The Node unit suite and frontend build pass, but the full handover scope is not complete. Do not describe this as production-ready.

## Not verified in this environment

- PostgreSQL migrations on an empty real database, wallet reconciliation, 100-way wallet concurrency and seat concurrency scripts.
- Redis connection, two-instance broadcast/presence, shared rate limits and distributed game-round ownership.
- Firebase project, native Google account picker, Android SHA fingerprints, `google-services.json`, token revocation and real-device Google login.
- LiveKit Cloud/self-hosted credentials, signed webhook delivery, TURN allocation, audio on three devices/networks, Bluetooth, screen-off/background audio and airplane-mode reconnect.
- Android Gradle debug/release APK/AAB, install, signing, Play internal test and foreground audio service.
- Railway deployment, persistent upload volume, backups/restores, readiness under load.
- `npm audit`, full penetration/IDOR/XSS/CSP review and measured k6/Artillery/LiveKit load tests.

## Material features still incomplete

- Seat request/approval, invitations, moving another speaker, co-host role, room-wide mute and versioned state snapshots/deltas.
- Redis-backed presence/heartbeat TTL, rate limiting and distributed locks.
- Manual UPI recharge request with UTR/screenshot, Finance approval/rejection, reversal and duplicate-UTR protection.
- Complete SVGA bounded queue/overlap policy and low-end device performance verification.
- Teen Patti distributed leader, complete lifecycle/reconnect/history/anti-cheat proof and full EV table for all games.
- Admin RBAC roles and permission map, step-up auth/TOTP and exhaustive route-role 401/403 tests.
- Notification device-token registry, FCM delivery/invalid-token cleanup, full event coverage and Android deep links.
- Full CSP, object storage adapter (S3/R2), full structured logging/PII review.
- Android foreground microphone/media service, audio focus, full Bluetooth handling and notification deep links.

## Dependency installation

The local environment did not complete `npm install`; `node_modules` and a reviewed lockfile are absent. `npm test` runs with Node built-ins and in-memory/fake stores. The owner must install dependencies on Termux or CI and run the PostgreSQL/Redis/LiveKit/Android acceptance commands before release.

## Asset behavior

Animated seat emoji require `lottie-web`. `npm install` vendors it to `public/js/lottie.min.js`; if absent, the app may attempt the jsDelivr fallback (requires internet). Premium SVGA/animated assets must not be replaced with placeholders.

## Status update 2026-12-18 (pass 3) — supersedes the corresponding lines above
Implemented (unit-tested with doubles; real PostgreSQL/Redis/FCM verification still pending): granular admin RBAC incl. seller/vehicle/SVG/salary/custom-gift modules, manual UPI recharge workflow, Redis rate limiting/locks/leader lease, device-token registry + FCM sender, TOTP step-up.
Still NOT done: full CSP, S3/R2 adapter, lockfile + `npm audit`, Teen Patti seat request/approval, Android foreground voice service/audio focus/Bluetooth/deep links/release build, `npm run test:e2e` (fails on the original too), all real-infrastructure verification, Redis-backed room presence/PK state (still process memory, see docs/GAMES.md: with >1 instance these remain per-instance).
