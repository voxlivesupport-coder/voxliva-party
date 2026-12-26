# VoxLiva security audit — source findings and unresolved work

Audit scope: static source review and Node unit tests in this environment. This is not a penetration test. PostgreSQL, Redis, Firebase, LiveKit, Android devices and production traffic were unavailable.

## Confirmed controls

- Authenticated REST and Socket.IO identity is derived from server-verified VoxLiva tokens, not client-supplied user IDs.
- Wallet balances are stored server-side; core schema has non-negative checks and a unique per-user/currency idempotency index.
- Wallet ledger append-only enforcement is added in migration `904_wallet_ledger_immutable.sql`; all corrections must be compensating entries.
- SVG sanitization and upload validation have dedicated unit tests.
- Admin routes have a broad `requireAdmin` guard and tests for ordinary-user denial.
- LiveKit token grants are derived from server room/seat state; signed webhook verification binds issuer, expiry and raw-body SHA-256.

## Confirmed gaps / unresolved risks

1. **No role-specific admin RBAC.** Current broad admin authorization is not the requested Super Admin / Administrator / Moderator / Finance / Support permission matrix. Per-action deny-by-default authorization and 401/403 role matrix are not complete.
2. **Rate limits are process-local.** `server/middleware/rateLimit.js` uses in-memory maps. This does not share limits across instances and resets on restart. Socket event limits are also process-local.
3. **Redis multi-instance safety is incomplete.** The Socket.IO Redis adapter is optional, but hub room presence, active game state and several caches remain in process memory. Do not run multiple web instances as if they share authoritative presence/round state.
4. **CSP is incomplete.** `server/app.js` currently sets only restrictive directives for object/base/form/frame; it does not provide a full script/style nonce policy. The legacy generated UI has inline scripts, so a full CSP needs a deliberate migration.
5. **Manual UPI recharge request workflow is incomplete.** The requested pending/UTR/screenshot/admin-approval/reversal workflow and Finance role are not implemented as a complete feature. Do not imply automatic payment or verified recharge delivery.
6. **Persistent object storage is not implemented.** Upload storage is local filesystem; production multi-instance durability requires Railway volume or an S3/R2 adapter and restore testing.
7. **Android release/background audio is not verified.** The wrapper/CI path is configured, but a real foreground microphone service, audio focus, screen-off continuity, Android 13 notification flow and release installation still need implementation/device tests.
8. **Dependency audit not run.** `npm install` did not complete in this environment, no lockfile is present, and `npm audit` was not run. Resolve dependency installation and create a reviewed lockfile before release.
9. **Real infrastructure tests not run.** No PostgreSQL wallet/seat concurrency run, Redis two-instance test, Firebase real login, LiveKit multi-network audio test, Playwright browser suite or load test was executed.

## Required next security work

- Complete RBAC and step-up authentication for wallet adjustment, role changes and recharge approval.
- Move auth/OTP/recharge/gift/bet/socket limits to Redis or another shared atomic store.
- Review every route for IDOR and every user-controlled `innerHTML` path for context-safe escaping.
- Complete upload magic-byte/re-encode and storage isolation review.
- Add production CSP with nonces/hashes after cataloguing inline scripts; add CSRF controls if cookie auth is introduced.
- Run `npm audit` on a locked dependency tree; scan the release ZIP for secrets.
- Execute PostgreSQL concurrency/reconciliation, Redis multi-instance, Firebase, LiveKit, Android and load tests on staging.

**Release label:** RELEASE CANDIDATE — NOT VERIFIED ON REAL INFRASTRUCTURE.

## Addendum 2026-12-18 (audit pass 2) — verified against source

| Finding | Verified | Status |
|---|---|---|
| Admin access was one binary `role='admin'` check; no least privilege | Yes (`server/middleware/auth.js`) | **Fixed**: granular RBAC (`server/auth/permissions.js`, migration `906_admin_roles.sql`). Roles: super_admin, admin, finance_admin, moderator, support_agent, game_manager, auditor. Every `/api/admin/*` route needs a named permission, enforced server-side; a route with no permission mapping throws at startup. Legacy admins (`admin_role` NULL) remain Super Admin, so nothing breaks. |
| `requireAdmin` on other modules (seller, vehicles, SVG, salary, custom gifts) would admit limited staff | Yes | **Fixed**: `requireAdmin` now admits only super_admin/admin. Those modules are not yet permission-granular. |
| Wallet adjust reachable by any admin | Yes | **Fixed**: `wallet.adjust` (Super Admin, Finance Admin only). |
| Privilege escalation via role assignment | n/a (new surface) | Only Super Admin assigns roles; never to self; last Super Admin protected; target sessions revoked; audit row in same transaction. |
| Racing payout 210% | Already corrected in code to 95% return (`server/games/gameService.js`); old table documented in comment | Not changed this pass. Business-rule owner should confirm. |
| Signup bonus 500,000 diamonds | Default of `SIGNUP_DIAMONDS`; paid once per device/e-mail/phone (`signup_bonus_claims`) | Changed 2026-12-20 (was 50,000,000 for every account). |
| Missing migration 027 | Yes; documented gap, no code references it | Left as is on purpose; no empty migration created. `schema_migrations` tracks by filename so the gap is harmless. |
| Rate limiter is process-local (`server/middleware/rateLimit.js`) | Yes | **OPEN**: not horizontally safe. Redis-backed limiter not implemented. |
| Manual UPI recharge/finance approval | Not present in source | **OPEN**: not implemented. |
| Device-token registry / FCM | Not present | **OPEN**. |
| `npm audit`, lockfile | No network in this environment | **OPEN** (blocked). |

Admin-role changes via `ADMIN_PUBLIC_IDS` re-promote those accounts to Super Admin at login; keep that list limited to owners.

## Addendum 2 (pass 3)
| Item | Status |
|---|---|
| Seller / vehicles / SVG / salary / custom-gift admin routes | **Fixed**: module permissions (`*.read` for GET, `*.manage` otherwise); seller balance adjust = `finance.write`; salary release = `salary.release`; plain Admin cannot move money. 44 routes, positive and negative tests (`tests/rbacModules.test.js`). |
| Manual UPI recharge | **Implemented** (migration 907, `server/recharge`). Never credits on submission/proof; atomic credit with ledger key `recharge:<id>`; duplicate live UTR unique index; reviewer cannot self-approve; private proofs (not under `/uploads`, magic-byte checked, 0600). SQL concurrency **unverified** (needs PostgreSQL). |
| Rate limits across instances | **Implemented** Redis sliding-window limiter (login/OTP/register/PIN always fail-closed; HTTP default closed). Lua **unverified** (needs Redis). Per-socket chat/emoji/voice flood limiters intentionally remain per-process. |
| Game-engine single-runner | Leader lease with fencing token replaces the manual `TEENPATTI_ENABLED=false` convention when Redis is configured. Failover **unverified** on real infrastructure. Engines' idempotent settlement was not re-audited. |
| Step-up | TOTP (RFC 6238 vectors verified), AES-256-GCM seeds at rest, one-time step use, 5 attempts / 5 min. Off unless `REQUIRE_ADMIN_TOTP=true` (so enabling is an operator decision; no recovery UI yet). |
| Push | Registry + FCM sender: own-token only, fixed templates, deep-link allow-list, invalid-token cleanup, delivery counts. Real FCM delivery **unverified**. |
| Open | Full CSP; S3/R2; lockfile/`npm audit`; e2e failure (pre-existing); Teen Patti seat features; Android. |
