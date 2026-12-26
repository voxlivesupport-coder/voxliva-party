# TEST REPORT — 2026-11-26

Environment: Node 22, **no network, no PostgreSQL, no Redis, no express/socket.io/pg packages installed, no browser**. Everything marked PASSED actually ran here.

## PASSED (ran)
- `npm test` (`node --test tests/*.test.js`): **239 / 239 pass** (state of the uploaded ZIP before the repair: 214 / 235, 21 failing, plus the 4 new tests).
- `node scripts/check-syntax.js`: Syntax OK (every project JS file); the inline script of `public/admin.html` was also checked with `node --check`.
- `node scripts/build-frontend.js`: built, 106 patches each matched exactly once. `node scripts/verify-ui.js`: "UI markup/CSS identical to original; only listed script blocks changed".
- Scenarios (in-memory stores, fake io + fake timers): ghost seats after restart, owner top seat <-> numbered seat, leave room, disconnect/reconnect inside and after the grace period, late joiner sees the same seats; DP live update / DP ban only touches that user, owner DP vs room cover separate; gift event id + all members receive it, gift snapshot on join, replay (reconnect/retry, even "everyone" with a different receiver set) charges once; PK Red/Blue totals, simultaneous gifts, replay, deadline boundary, winner + persisted result, restart rebuild; Greedy Baby (leave/bet/leave refund keys, identical concurrent bets), Teen Patti, race, red packet, lucky bag, frames: single charge for identical concurrent requests, insufficient balance, no negative balance, ledger consistent; room lock; admin wallet adjust (reason, no negative, audit, idempotent).
- Admin routes against a STUB database: every route behind `requireAdmin` (non-admin → 403 and no DB access), wallet adjust, DP ban (+ live room push), ID ban + admin protection, room actions, gift availability/history, user detail, parameterised search.
- Client bridge executed in a Node `vm` sandbox: "my" DP never the owner's, `onMemberUpdated`, stale seat cache replaced, gift de-duplication, snapshot gift lines in time order without replaying animations, one shared socket.

## FAILED
None.

## NOT VERIFIED (needs your Termux / a networked host)
- All new and existing **SQL against real PostgreSQL**: `roomGifts`, admin `userDetail` / `walletOf` / `giftTransactions` / `giftAction`, `reconcileSeats` seat clearing via `clearSeat`, migrations 001-011 (`npm run migrate`), `npm run test:integration`.
- Real **Socket.IO transport** with two real devices (seat sync, DP refresh, gifts, voice) and `npm run test:e2e` (needs express, socket.io, Playwright browsers).
- The Admin page in a browser (only its script syntax was checked).
- Row-lock concurrency under real PostgreSQL (tests use a serialising in-memory store).
- Server restart with a real DB (simulated by rebuilding state from the store functions).
- Redis / multi-instance.

## Remaining limitations
- Presence is in server memory (single instance). `reconcileSeats` assumes that: with several instances behind the Redis adapter it could empty the seat of a user connected to another instance.
- A PK that was running when the server restarted is finished in the DB the first time somebody joins that room again (not at the original deadline).
- Gifts to the owner while on the top seat (index 8) do not score in PK (existing rule).
- DP Ban clears `photo_url`; DP Unban does not restore the old picture (the user uploads a new one).
- The join snapshot lists the newest 30 completed gifts of the room.
- Replay detection for gifts uses the sender's diamonds ledger key; a client must not reuse one idempotency key for different money operations (the client generates a random key per action).
- Unrelated admin pages still show their "not connected" notices; Seller/Family/SBIP untouched.
