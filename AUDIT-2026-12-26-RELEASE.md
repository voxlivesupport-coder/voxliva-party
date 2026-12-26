# VoxLiva audit and fixes, 2026-12-26

**Status: not yet verified as production-ready.** 649/649 automated tests pass (643 existing + 6 new), and the syntax check passes.
The tests use in-memory stores and fakes. Nothing was run against PostgreSQL, a LiveKit server, a browser or a phone, and nothing was deployed.

## Decide before releasing any salary

The published policy (`public/policy/weekly-target.html`) and the server table (`migrations/901_weekly_salary.sql`) disagree on tiers 3–19.

| Gifts | Published | Server pays |
|---|---|---|
| 130M | 91M | 119M |
| 340M | 238M | 312M |
| 930M | 790.5M | 900M |
| 1B | 900M | nothing extra (stays at the 930M tier, 900M) |

- The published table follows even rates (70%, 80%, 85%, 90%). The server table looks shifted by one row from tier 3. This is an inference; the existing test treats the server table as official.
- No rate was changed. If the published table is right, run `database/optional/salary_tiers_published_policy.sql` after a backup.
- The maximum is 900M Diamonds in both tables, and the server enforces it.
- To review past payments:

      SELECT u.public_id, p.period_id, p.total, p.tier, p.salary, p.status FROM salary_payouts p JOIN users u ON u.id=p.user_id ORDER BY p.period_id, p.tier;

Also confirm: salary counts only gifts the room owner personally receives, while the room's target progress counts all gifts sent in the room.

## Bugs fixed

| Bug | Root cause | Fix |
|---|---|---|
| Muted seat could speak | Taking a seat always granted publishing | Muted state is respected |
| Listener could speak with an old token | Token stays valid until expiry | Seat re-checked on LiveKit `track_published` webhook |
| Banned user stayed in voice for the reconnect grace period | Ban only dropped the socket | Seat freed and voice removed at once (ban, suspend) |
| Admin could not ban by special ID | Only 8-digit IDs accepted | Special ID resolves to the account (ID ban, DP ban pages) |
| Paid salary history could be erased | Recalculating a half-released week deleted all payout rows | Blocked in service and database transaction |
| No "salary detected" notice | Not implemented | Sent on calculation, once per user and week |

## Reviewed, no change made
- **Room feed:** gift and chat lines clear after 30 s, as the owner confirmed. Database records and daily/weekly/monthly rankings are kept.
- **Gift records:** written in one transaction with the wallet debit, with unique idempotency keys. Nothing deletes them.
- **Rankings:** computed from stored gifts. Archiving is restart-safe and guarded by a database lock. Set `RANKING_TIMEZONE` (salary uses UTC+5:30, so probably `Asia/Kolkata`) before the first archive runs. Past rankings are available by API (`/api/rankings/archive`).
- **Salary credit:** wallet, ledger, notification and paid status commit together; a unique key blocks double payment.
- **Temporary ban, DP ban:** expiry and persistence are enforced in code.
- **Mesh voice:** listeners' clients only play seated speakers.

## New database migrations
None.

## Known limitations and not done
- Security: partial review (ban enforcement, voice permissions, headers, CORS, health). Not a full audit of XSS, SQL injection, uploads or dependencies.
- Performance: no profiling, load test or optimisation.
- Play Store: not checked. Account deletion is an email request processed by hand; there is no in-app automated deletion.
- With several server instances, room presence is per instance, so instant eviction only reaches users on the instance handling the request.
- Admin features other than bans and salary were not exercised.

## Deployment
1. Back up the database (`scripts/backup-db.sh`) and the uploads folder.
2. Decide the salary table (above).
3. Deploy the code to staging; run `npm install`, `npm test`, `npm run test:integration` (use a disposable database).
4. Set `RANKING_TIMEZONE`. In LiveKit, set the webhook URL to `https://<your-domain>/api/webhooks/livekit`.
5. Start with `npm start`; check `/health` and `/ready`.
6. On two or three phones: send a gift, re-enter the room; take a muted seat; leave a seat while talking; ban a test ID.

Production health check: not run.
