# Test results (real runs; environment: sandbox with NO network, NO PostgreSQL/Redis/LiveKit/SMS/Firebase)

Run date: 2026-11-14 (Session 9), Node v22.

| Suite | Command | Result |
|---|---|---|
| Unit (in-memory stores): auth, profile, rooms, hub, wallet, gifts, games, teen patti, greedy baby, voice, dm, checkin | `npm test` | **153 / 153 pass** |
| Browser e2e: bridge (onboarding, profile, search, follow, ROOM follow, rankings screen, room list) | `node tests/e2e/bridge.e2e.js` | **36 / 36 pass** (MOCK API) |
| Browser e2e: room (seats, chat, gifts, games, DM, voice) | `node tests/e2e/room.e2e.js` | **44 / 44 pass** (MOCK API + FAKE Socket.IO + FAKE LiveKit) |
| UI preservation (markup/CSS byte check) | `npm run verify:ui` | **pass**: only listed script blocks changed |
| UI preservation (pixels, first screen) | `node scripts/screenshot-diff.js` | **0 differing pixels** at 390x844 and 360x740 (first screen only; room screens not pixel-compared) |
| Syntax | `npm run check` | OK |

## UNVERIFIED (could not run here — run these on a networked machine)
- `npm install` (no package-lock.json yet; create it on first install and commit it)
- Migrations 001–005 against real PostgreSQL: `npm run migrate`
- Postgres store / wallet SQL / concurrency: `VOX_TEST_DATABASE_URL=... npm run test:integration`
- `node server.js` startup with real express/socket.io, real Socket.IO multi-client behaviour
- Real LiveKit audio, TURN, Redis adapter, SMS delivery, Firebase login
- Termux install script and Android run
- Clean-extract install of the final ZIP with `npm install`
- `scripts/backup-db.sh` / `restore-db.sh`: `sh -n` syntax OK and argument guards tested (refuses without `--yes`, missing file, missing DATABASE_URL). A real dump/restore is UNVERIFIED (no PostgreSQL here).

## Session 11 re-run
`npm test` 162/162, bridge e2e 40/40, room e2e 45/45 (mock API + fake Socket.IO), verify-ui identical, syntax OK. All still MOCK/FAKE-backed for network parts; see UNVERIFIED list above.
