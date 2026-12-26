# VoxLiva repair pass — 2026-12-14

Scope: audit of the existing project and repair of defects found. No new product features. No database, `.env`, wallet data or Firebase config was touched
(the ZIP contains none of them). **No migration was added.**

## What was audited (code reading + unit tests)
Auth (password / device / OTP / Firebase), sessions, wallet + ledger, gifts, daily check-in, Seller Center + legacy seller sales, admin panel routes,
Socket.IO hub (rooms, seats, chat, PK, rocket, lucky bag, voice signalling), uploads (photo, SVG), schema constraints/indexes, migration runner,
frontend build pipeline, Google/Firebase client, DOM-injection sinks (targeted), security headers.
Games (Teen Patti, Greedy Baby, Fruit Wheel, Slot777), vehicles, frames, rankings, DM: covered ONLY by the existing unit tests; not re-audited line by line.

## Bugs found and fixed
| # | Severity | Bug | Fix | Files |
|---|---|---|---|---|
| 1 | High | Admin **mute / unmute / suspend / ban revoked every refresh token**. A "Create ID" device account has no other credential, so the owner lost the account permanently (unban/unmute did not help). | No revocation; ban/suspend are already enforced per request by `authenticate()`; mute is applied live (see 2). `force_logout` still revokes. | routes/admin.js |
| 2 | High | Mute never reached connected sockets (`socket.data.user` is a connect-time snapshot); the revoke in (1) was the workaround. | New `hub.refreshUser()` refreshes live sockets, room presence, voice publish rights. | sockets/hub.js |
| 3 | High | `refresh()` consumed the refresh token **before** checking ban/suspend, so a suspended device account burned its only token. | Check first, then rotate. | auth/authService.js |
| 4 | High | 4-digit room PIN could be brute-forced (no attempt limit; scrypt on the event loop = DoS). | 5 wrong PINs / 15 min per user+room, 60 per room; owner exempt; entering without a PIN is not counted. | sockets/hub.js |
| 5 | Medium | Login lockout keyed by identifier only: anyone could lock any account/ID out for 15 min. | Key = identifier+IP (5), plus per-identifier ceiling (40). | auth/authService.js, routes/auth.js |
| 6 | Medium | Two simultaneous first Google sign-ins of one account → 409 on the loser. | Loser logs into the winner's account (one account only). | auth/authService.js |
| 7 | Medium | Google popup opened after an async SDK download → blocked by mobile browsers; new Google users got a hardcoded country `IN`. | SDK preloaded on the login screen; friendly error texts; country never invented. | frontend/googleSignIn.client.js (+googleSignInPatches.js), public/js/vox-api.js, public/index.html (rebuilt) |
| 8 | Medium | Only chat/gift/lucky-bag/voice had socket rate limits. | One flood cap over every event: 400 / 10 s / user. | sockets/hub.js |
| 9 | Medium | Memory/timer leak: one `setInterval` + Map entry per user ever connected. | Timer-less limiters + 5-min sweep. | middleware/rateLimit.js, sockets/hub.js |
| 10 | Medium | DB constraint violations (duplicate, bad value) returned 500. Reopening a room whose owner has another open room → 500. | SQLSTATE → 409/400 mapping (still logged); reopen → 409. Invalid family id validated. | routes/adapter.js, routes/admin.js |
| 11 | Medium | Pool hard-coded to 10, no connect/statement/idle-tx timeouts. | `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`, `DB_IDLE_TX_TIMEOUT_MS`; migrations exempt from the statement timeout. | db.js, config/index.js, scripts/migrate.js |
| 12 | Low | No CSP at all. | Baseline `object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'` (cannot break the inline-script UI; checked embedded games/admin). Full `script-src` needs a UI rewrite — NOT done. | app.js |
| 13 | Low | `npm run build` was **red** before this pass (verify:ui compared markup with the 2026-11 original although the home cards were changed on purpose). The NEON doc claimed PASS. | Approved-baseline hash (`scripts/ui-markup-baseline.json`); unreviewed markup changes still fail. | scripts/verify-ui.js |

## Tests
Real integration: **none could run here** (no network, no `node_modules`, no PostgreSQL, no Redis, no browser).
Passed, in-memory/mocked only: `npm run check`, `npm run build` (check + frontend build + UI guard), `npm test` = **414/414** (396 existing + 18 new in
`tests/repair-2026-12-14.test.js`; one legacy assertion that required ban to revoke tokens was updated, see bug 1).
Failed in this sandbox for lack of dependencies (not code failures): `tests/e2e/*`, `tests/integration/pg.integration.js`.
Not tested: load/concurrency numbers, Android browser/Termux run, real Google popup, LiveKit/TURN, two-phone voice, Redis multi-instance.

## Remaining blockers / owner decisions (not changed)
- **Run on Termux before trusting any of this**: `npm install`, `npm run migrate`, `VOX_TEST_DATABASE_URL=<separate test DB with "test" in name> npm run test:integration`, `npm run test:e2e`.
- Signup bonus (50,000,000 Diamonds) is granted to **every** new account; device registration is limited only by an in-memory 30/hour/IP limit → bonus farming is possible. Business decision.
- Google sign-in creates a **new** account; it does not link to an existing device account (`linkFirebase` exists but is unused). Google signups skip birthday/age gate and gender.
- Rate limits are in-memory (single instance); Redis is used only for the Socket.IO adapter.
- `revalidateAll` runs 2 queries per socket every 60 s — measure at your real concurrency.
- Check-in comment says Beans while code pays Diamonds (behaviour unchanged).
- Firebase: `http://<LAN-IP>:3000` can never be an authorized domain. Use `http://localhost:3000` on the phone itself, or an HTTPS domain added under Firebase → Authentication → Authorized domains.
- Local-disk uploads, no object storage; no admin 2FA.

## Apply (Termux) — your .env and database are untouched
```
cd ~/storage/shared/Download && unzip -o VoxLiva-2026-12-15-REPAIR.zip -d "$HOME" && cd "$HOME/voxliva_audit" && bash START-VOXLIVA-TERMUX.sh
```
Optional `.env` additions: `DB_POOL_MAX=10`, `DB_STATEMENT_TIMEOUT_MS=30000`.
Rollback: re-extract the previous ZIP over the folder (no migrations were added, so the database needs no rollback). Backup first: `bash scripts/backup-db.sh`.
