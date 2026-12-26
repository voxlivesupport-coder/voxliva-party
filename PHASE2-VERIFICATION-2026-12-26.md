# VoxLiva Phase 2 verification, 2026-12-26

## Gate: NOT PRODUCTION READY. Do not deploy yet.

## Stop items

1. **No database backup exists.** Railway production Postgres had 0 backups and no schedule. A manual backup was attempted and refused (needs a Pro workspace). Nothing changed. Run `scripts/backup-db.sh` from a computer with `pg_dump` and the database's public connection string, or upgrade and back up in Railway.
2. **The ZIP may not match what was deployed.** Production applied `913_restore_gift_bean_rewards.sql` on 2026-12-20. That file is not in the ZIP. Compare with GitHub `labibanismondol-hash/Voice-party-` (`main`) before deploying.
3. **Uploads are not on a volume.** The app service has no volume and no `UPLOAD_DIR`, and the code saves photos to local disk. Uploaded files should be expected to vanish on each redeploy. Attach a volume, set `UPLOAD_DIR` to it, and copy any surviving files first.
4. **Salary policy not approved** (table below).

## Production observations (read-only, Railway logs)
- Latest deployment is marked FAILED. The last app log lines seen (2026-12-21 08:06) show `redis.railway.internal` not resolving, then shutdown. Current uptime: NOT VERIFIED.
- On 2026-12-20 the app logged `VOICE_PROVIDER=mesh` with no TURN server, so LiveKit was not in use then. Some mobile networks block audio in that setup.
- 2026-12-20 17:11–17:13: `/api/wallet` returned 500 after 30–40 s and logins failed after 10 s. Postgres shows lock waits on `wallets` and `game_state`. **The transaction holding the locks was not identified.** The balance read no longer writes, which removes one way it got stuck; the underlying cause may recur. Enable `log_lock_waits` to capture it.
- Photo uploads took 16–170 s, several abandoned by the client. Cause not determined.

## Changes in this phase
- Ban, suspend and mute now reach other server instances through the existing Redis adapter (tested with a fake relay only; production ran 1 replica).
- Balance read no longer inserts a wallet row first.
- Removed the hardcoded "12" on the admin notification bell.
- Added authorization tests for the admin API.

## Test evidence
`node --test tests/*.test.js`: **656 passed, 0 failed**. Syntax check OK. All use fakes or in-memory stores.

| Area | Status |
|---|---|
| Admin authorization | 95 route registrations reject no-token and normal-user calls (stand-in Express and pg) |
| Admin UI wiring | Every `/api/` path named in admin scripts has a server route (path match only, not method or behavior) |
| Admin features against PostgreSQL | NOT VERIFIED |
| `npm install`, `npm run test:integration`, migrations | NOT VERIFIED (no package registry or database here) |
| Restart recovery, persistence | NOT VERIFIED |
| LiveKit real server, token expiry, audio | NOT VERIFIED |
| Redis cross-instance | NOT VERIFIED |
| Load, latency, CPU, memory | NOT VERIFIED (only the log observations above) |
| Dependency vulnerabilities | NOT VERIFIED (`npm audit` needs the registry) |
| Android, microphone, background, notifications | NOT VERIFIED (no device) |
| Play Store requirements | NOT CHECKED. Account deletion is a manual email process |
| Staging build, deployment | Not done |

## Security review (code reading and static checks, not a penetration test)
- SQL: interpolated fragments sampled are fixed column lists or whitelisted names; values are parameters.
- LiveKit webhook: signature, issuer, expiry and body hash are checked.
- Profile uploads: file type decided by content bytes. Other upload paths were not reviewed in depth.
- XSS: a pattern scan of the admin page found an escaping helper in use and no confirmed hole. The user app was not fully reviewed.
- Socket.IO: handshake authenticates the token. Per-event authorization was not exhaustively reviewed.

## Salary comparison (server unchanged; optional script NOT run)

| Tier | Gifts | Server pays | Published | Server minus published |
|---:|---:|---:|---:|---:|
| 1 | 50M | 35M | 35M | 0 |
| 2 | 90M | 63M | 63M | 0 |
| 3 | 130M | 119M | 91M | 28M |
| 4 | 170M | 147M | 119M | 28M |
| 5 | 210M | 175M | 147M | 28M |
| 6 | 250M | 203M | 175M | 28M |
| 7 | 290M | 238M | 203M | 35M |
| 8 | 340M | 312M | 238M | 74M |
| 9 | 390M | 360M | 312M | 48M |
| 10 | 450M | 408M | 360M | 48M |
| 11 | 510M | 464M | 408M | 56M |
| 12 | 580M | 512M | 464M | 48M |
| 13 | 640M | 560M | 512M | 48M |
| 14 | 700M | 646M | 560M | 86M |
| 15 | 760M | 697M | 646M | 51M |
| 16 | 820M | 756.5M | 697M | 59.5M |
| 17 | 890M | 790.5M | 756.5M | 34M |
| 18 | 930M | 900M | 790.5M | 109.5M |
| 19 | 1B | 900M (stays at tier 18) | 900M | 0 |

Ceiling in both: 900M Diamonds. Salary counts gifts the room owner personally receives; room target progress counts all gifts in the room. Confirm that this is intended. No real salary was released.

## To finish verification
1. Back up. 2. Reconcile with GitHub. 3. Create a **disposable** staging database (some test scripts reset it), then run `npm install`, `npm test`, `VOX_TEST_DATABASE_URL=<staging> npm run test:integration`, `npm run test:redis-integration` (`REDIS_TEST_URL`), `npm audit`. 4. Set `VOICE_PROVIDER=livekit` in staging and the LiveKit webhook to `/api/webhooks/livekit`. 5. Test with 3 phones: speaker, listener, muted seat, leave seat, ban, network switch, app in background.
