# PROJECT_STATUS.md — VoxLiva Integration

Last updated: Session 9 (2026-11-14)

## Environment limits (this session)
- bash has NO network: `npm install`, PostgreSQL, Redis, Firebase, SMS, LiveKit/Agora cannot be installed or called here.
- Consequence: code can be written and unit-tested only with what is already installed; full integration tests must be run by the owner on Termux / a networked host. Nothing is marked "Passed" unless actually run.

## Phase 1 — Analysis (DONE)
### VoxLiva-Clean-Fixed.html
- 5.6 MB single file, 2803 lines (3.5 MB after removing 45 base64 assets). 10 `<style>`, 10 `<script>` blocks.
- Screens: v-home, v-me, v-prof, v-user, v-search, v-msg, v-wallet, v-svip, v-lvl, v-medal, v-rank, v-rec, v-cp, v-ex, v-following, v-vis, v-inv, v-mod, v-acc, v-set, v-lang, v-help. Also `#vxob` onboarding, `#room-mini`.
- 183 onclick handlers, 372 ids.
- Backend wiring today: NONE (no Socket.IO, no /api calls). Only external call: YouTube oEmbed.
- State today: localStorage keys `vr_state_v2`, `vl_gifts`, `pingpongProfilePhoto`, `pingpong_open_room_v1` (demo wallet, records, rooms, gifts, profile).
- Wallet logic (client-side, MUST move server-side): beans->diamonds exchange table EX, addRecord, ppSave/ppLoad.
- Huge embedded blobs (SVGA, Ludo game, level art, badges) — must be preserved byte-for-byte.

### Old PingPong ZIP (626 files)
- Node 22, Express 4, Socket.IO 4, pg, ioredis, firebase-admin, agora-token, livekit-server-sdk, multer, jimp, S3.
- server.js ~10.4k lines: 194 HTTP routes, 62 `socket.on` events (join-room, take-seat, send-message, send-gift, voice-offer/answer/candidate, mod-*, etc.).
- db/: schema.sql, migrate.js, 3 migrations. redis/: presence, roomState, sessionStore, socketAdapter. agora/, public/voice-sfu.js, cloudflareTurnClient.js.
- 50+ test files in test/.
- Out of scope for VoxLiva (candidates to exclude): agency*, games/ (slots, rocket, teen patti), ai/, diamondSeller*, merchant, monitoring/grafana, android/, most admin pages.

## Phase 2 — NEXT STEPS
1. docs/FEATURE-INVENTORY.md: map each VoxLiva screen/button -> backend endpoint/socket event -> old module (or "new").
2. Decide module keep/drop list (docs/MODULES-TAKEN.md, docs/MODULES-EXCLUDED.md).
3. Skeleton: package.json (minimal deps), server.js, server/{routes,middleware,sockets,services}, db/migrations.
4. Auth (register/login/session) + profile + search APIs, with tests.
5. Rooms/seats/chat sockets, then wallet + gifts (atomic SQL transactions), then voice token (LiveKit/Agora).
6. Frontend: add a separate `public/js/vox-api.js` bridge; do NOT alter existing markup/CSS. Replace localStorage authority with API calls.
7. UI preservation check: byte-compare all non-script HTML/CSS/asset content before vs after.
8. Termux scripts, .env.example, docs, tests, final ZIP + clean-extract verification.

## Tests run
None yet.

## Known blockers
- Need from owner: Firebase project credentials, SMS provider, LiveKit/Agora keys, TURN, managed PostgreSQL/Redis URLs.


## Session 1 progress log
- DONE P1: docs/FEATURE-INVENTORY.md, docs/MODULES-TAKEN.md, docs/MODULES-EXCLUDED.md, TODO.md.
- KEY FINDING: old server.js stores data in JSON files; old Postgres schema was never executed and the wallet ledger it references is missing. => VoxLiva backend is NEW and Postgres-first; only helpers from old security/, voice_sfu/, storage/, redis/, sms/ are reused.
- KEY FINDING: embedded room has many client-side games/rewards using Math.random + client wallet (red packet, racing, lucky bag, rocket, PK). These must be moved server-side (P8).
- DONE (P2, partial): package.json, .env.example, .gitignore, server/config, server/db.js, scripts/migrate.js, scripts/check-syntax.js, database/migrations/001_core.sql, server.js (health/ready/graceful shutdown/static).
- DONE (P6, partial): server/services/walletRules.js (pure) + wallet.js (SQL ledger, exchange, gift, admin adjust).

## Tests run (real results)
- `npm test` (node --test tests/*.test.js): 5/5 pass — walletRules (exchange table, idempotency key, quantity, overflow). 
- `node scripts/check-syntax.js`: Syntax OK.
- NOT RUN (impossible here: no network/Postgres/npm registry): migration 001 against real Postgres, wallet.js SQL paths, server.js startup with express. These are UNVERIFIED.

## Next
P3 auth (reuse old security/* after review), then P4 profile/search, P5 rooms/sockets. server.js has no API routes or sockets yet; public/index.html (VoxLiva HTML) not yet copied.


## Session 1 — update 2 (P3 + P4 done in code)
- Verified at start: all earlier files intact.
- P3 DONE (code + unit tests): server/auth/{tokens,password,validate,authService,sms,firebase,pgStore}.js, middleware/{rateLimit,auth}.js, routes/{adapter,auth}.js. Features: register, password login (scrypt), refresh-token rotation + reuse detection, per-device logout / logout-all, OTP (hashed, expiry, attempts, cooldown, hourly cap; SMS via termux or http gateway), Firebase ID-token login, login lockout, banned-user checks.
  Design note: no jsonwebtoken/bcrypt dependency (node:crypto only) -> works on Termux without native builds.
- P4 DONE (code + unit tests): services/{profileService,photoService}.js, auth/pgProfileStore.js, routes/users.js. Profile get/update, search (users+rooms, LIKE-escaped), follow/unfollow/followers/following, visitors (1/hr/visitor), photo upload (magic-byte check, 5MB cap, random names).
- server/app.js wires everything (CORS allowlist, security headers, /health, /ready, /uploads CSP). server.js loads server/sockets if present (P5).
- Removed multer/bcryptjs from package.json (not needed).

## Tests (real results)
- `npm test`: 37/37 pass (walletRules 5, auth 18, authRoutes 5... profile 8, etc.). Syntax OK.
- UNVERIFIED (no network/Postgres/express here): pgStore.js, pgProfileStore.js, wallet.js SQL, migration 001, server/app.js runtime, HTTP route mounting, CORS headers behaviour. Needs `npm install` + Postgres on Termux/host; integration test script to be added in tests/integration/.

## Next: P5 rooms/seats/chat/Socket.IO.


## Session 1 — update 3 (P5, P6, P7 done in code)
- Verified at start: all earlier files intact (56 tests passed before new work).
- P5 (found complete): rooms/seats(8)/members/chat/kick/ban/admins, presence with 15s reconnect grace, 002_rooms.sql, routes/rooms.js, sockets/hub.js + sockets/index.js (authenticated handshake, optional Redis adapter).
  LIMITATION: hub presence is in-process memory. With several instances, Socket.IO events fan out via the Redis adapter but presence/online counts are per instance. Run ONE instance until presence is moved to Redis.
- P6: services/walletService.js (store-injected), wallet/pgWalletStore.js (row locks, ledger, idempotency), routes/wallet.js (/api/wallet, /ledger, /exchange, /api/gifts, /history, admin adjust), hub `gift:send` (to one user or 'all' seated; server charges; broadcasts `gift:sent`, `wallet:changed`), 003_gift_seed.sql (3 gifts from the HTML).
  OWNER DECISIONS NEEDED: (a) receiver bean reward per gift (seeded 1:1 with diamond price — assumption); (b) how users get diamonds: HTML has no recharge screen, so only admin adjust exists now.
- P7: voice/voiceService.js, routes/voice.js (POST /api/rooms/:id/voice -> LiveKit URL + token + iceServers; canPublish only for un-muted seat holder), hub pushes live permission on seat take/leave/mute/kick/lock.
  Agora is NOT implemented (LiveKit only). TURN: TURN_URLS + static creds or TURN_SHARED_SECRET (coturn).

## Tests (real results, this session)
- `npm test`: 83/83 pass (walletRules 5, wallet 11, gifts 9, voice 7, auth 18, authRoutes 5, profile 8, rooms ~10, hub ~11).
- Syntax check OK for all .js.
- UNVERIFIED (needs Postgres/express/socket.io/LiveKit — not available here): all pg*Store.js SQL, migrations 001-003, server/app.js runtime, real Socket.IO transport, LiveKit connectivity, Redis adapter, SMS/Firebase.

## Next: P8 server-authoritative games (Lucky Bag, PK, Rocket, Racing, Red Packet), then Ludo/GB/TeenPatti review, P9 frontend bridge, P10 UI-preservation diff, P11 Termux/Railway scripts + docs, P12 ZIP.


## Session 1 — update 4 (P8 mostly done)
- Gift semantics fixed to match the HTML: price x qty is charged ONCE; with 'Everyone' it is split between seated receivers (walletRules.splitEvenly). Tests updated.
- P8 DONE (code + unit tests): migration 004_games.sql (user_stats, game_state, user_frames, lucky_bags/claims, users.equipped_frame), server/games/{gameService,pk}.js, routes/games.js, hub events `luckybag:send`, `pk:open|start|end|close`, `rocket:launch`, gift hooks (rocket bar inside gift tx), pk state in `room:join`.
- FINDINGS: GB overlay = gift banner (visual only). Ludo = client-only bots, no wallet. Teen Patti and Greedy Baby are client-side betting games (fake pots/bots, read/write `parent.S.coins`) -> need a server round engine (P8b) AND a JS-only change inside the embedded game scripts in P9.
- Full list of decisions/limits: docs/GAMES.md (racing RTP 210% warning!).

## Tests (real results)
- `npm test`: 102/102 pass. New: games.test.js (13), gamesHub.test.js (5), wallet/gifts updated, walletRules +1.
- UNVERIFIED unchanged: Postgres SQL (all pg*Store.js, migrations 001-004), express runtime, real Socket.IO, LiveKit, Redis, SMS/Firebase.

## Next
P8b Teen Patti/Greedy Baby engine -> P9 frontend bridge (public/index.html = HTML with a separate vox-api.js; replace PP/S.coins/localStorage authority; port ppLvCalc; wire onboarding/profile/search/messages/wallet screens) -> P10 UI-preservation diff (Playwright screenshots + byte compare of non-script parts) -> P11 Termux/Railway scripts + docs + integration test script -> P12 ZIP, extract, clean install/start.


## Session 1 — update 5 (P8b Teen Patti)
- Verified at start: P3-P8 files intact, 102/102 tests passed, syntax OK.
- DONE: tests/teenPatti.test.js (8 tests: hand ranking incl. A-2-3, deal, 2.9x payout, bet debit/validation/replay, settle-once, restart does not double-pay, concurrent overdraw blocked). Wired: app.js (engine), routes/games.js (2 endpoints), sockets/index.js (tp room + emitter), server.js (start/stop). Added pgProfileStore.findById.
- `npm test`: see run below (110 expected). UNVERIFIED unchanged: Postgres, express runtime, real Socket.IO.
- LIMITATION: crash-recovery test restarts the engine on shared in-memory state; a real process crash with Postgres is UNVERIFIED.
- NEXT: Greedy Baby engine (same pattern), then P9 frontend bridge.

## Session 1 — update 6 (Greedy Baby)
- CORRECTION: `GB_B64` in the embedded room is the Greedy Baby game (8 foods, 20 s rounds), not a gift banner. Earlier note was wrong; docs/GAMES.md fixed.
- DONE: server/games/greedyBaby.js + tests/greedyBaby.test.js (7), routes/sockets/server wiring (`/api/games/greedybaby*`, `gb:subscribe`).
- OPEN: tiles 'Lucky777' and 'GreedyFarm' use type 'g' in PGAMES (dispatch not yet inspected — probably the generic racing sheet; verify in P9).


## Session 2 — update 7 (P9 started: onboarding + wallet exchange + logout bridged)
- Resumed from status file. NOTE: TODO.md/STATUS lagged behind the disk: P9 scaffolding (build-frontend.js, verify-ui.js, frontend/patches.js, public/js/vox-api.js, tests/e2e/bridge.e2e.js, source/ = untouched original, verified byte-identical to the uploaded HTML) already existed.
- FOUND BUG in earlier P9 work: the visible new-user flow is the `#vxob` onboarding (Google -> country -> profile -> Submit -> ID -> Continue), which created a LOCAL random 7-digit ID. The earlier patch only covered the hidden `#id-create-modal`. FIXED: patches now cover onboarding Submit (server account), ppLoad (cached profile trusted only with a server session), exchange, logout, and old create-id modal. e2e rewritten to drive the real onboarding.
- Server: migration 005_profile_fields.sql (users.birthday, users.gender); validators birthday (real calendar date, not future, >= 1900, age >= 13) and gender; deviceRegister now REQUIRES birthday+gender (age gate enforced server-side, birthday never returned); gender exposed in publicUser.
- Build: `node scripts/build-frontend.js` -> 6 patches. `node scripts/verify-ui.js`: markup/CSS IDENTICAL to original (sha256 accd50a0...); only script blocks 3 and 7 changed.

## Tests (real results, this run)
- `npm test`: 119/119 pass (auth +1: age gate/required fields).
- `node tests/e2e/bridge.e2e.js` (Playwright/Chromium, MOCK API, 390x844): 14/14 pass — onboarding shown, under-13 blocked, server-created account (country BD, birthday, gender), server-issued ID shown, balances from server, exchange via server, local tampering overwritten after reload, session restore with rotated refresh token, logout revokes session, no page errors.
- UNVERIFIED (no Postgres/express/socket.io/LiveKit/network here): all pg*Store.js SQL, migrations 001-005, server/app.js runtime, real Socket.IO, LiveKit, Redis, SMS, Firebase. e2e uses a mock API, so it proves bridge wiring only.

## Decisions / limits recorded
- Server IDs are 8 digits (HTML demo used 7). Layout unaffected; OWNER may prefer 7 digits (change authService.newPublicId + login regex).
- "Continue with Google" button is UI-only in the HTML (it just goes to the country screen). New accounts are device accounts. There is NO login screen in the UI, so signing in on a second device is NOT possible until Google/Firebase login is wired (needs Firebase web config from owner). Server already has /api/auth/firebase.

## P9 remaining (bridge not yet written)
profile edit/photo/bio (v-me, v-prof), user search + follow/following/visitors (v-search, v-following, v-vis, v-user), room list + create/join (v-home), embedded room <-> Socket.IO (seats, chat, gifts, members, mini-room), voice (LiveKit client), messages/DM (v-msg), games hooks (rocket/PK/lucky bag/racing/red packet/teen patti/greedy baby), SVIP/level/medal/CP/inventory screens, records from ledger, Firebase Google login.


## Session 3 — update 8 (P9: profile edit, photo, search, follow/following/visitors bridged)
- Verified at start: all earlier work intact (124 unit tests, syntax OK, UI markup/CSS identical, e2e 14/14). NOTE: the disk was ahead of an earlier chat summary (P3–P8b + part of P9 already existed); this status file is the source of truth.
- Server: getCounts now includes distinct `visitors` (pg + memory store); own profile (`GET /api/users/me`) returns `visitors`; other users' profiles never expose it. +1 unit test.
- Bridge (public/js/vox-api.js): saveProfile (PATCH), uploadPhoto (client downscale to <=1024px JPEG, PUT), searchProvider (replaces the HTML's own `VoxSearch.provider` seam — no fake/local users), setFollow, syncFollows (rebuilds the Following cache from the server, paged), profileOpened (real counts; records the visit), applyProfileToDom (real follower/visitor counts, visitors text, country, gender, photo — text only, no markup added). `activate()` runs after every successful load, including right after onboarding.
- Patches (frontend/patches.js, now 11, each must match exactly once): profile save, photo change, follow button, open-user hook, follow re-render hook. `node scripts/verify-ui.js`: markup/CSS IDENTICAL to the original; only script blocks changed.
- localStorage `voxliva_follow_v1` is now only a render cache, overwritten from the server on boot.

## Tests (real results, this run)
- `npm test`: 125/125 pass. `node scripts/check-syntax.js`: OK.
- `node tests/e2e/bridge.e2e.js` (Playwright, MOCK API): 24/24 pass — adds counts, Profile Modify real country/gender, profile PATCH, photo upload as resized JPEG, server search (users+rooms), no fake users on unknown query, profile open loads counts, follow/unfollow via server, Following list rebuilt from server after clearing device storage.
- UNVERIFIED (unchanged): real Postgres/express/socket.io/LiveKit/Redis/SMS/Firebase; e2e proves bridge wiring against a mock only.

## Known gaps in this slice (tracked in TODO.md)
- Room follow (`#vu-rfollow`) is still device-local: needs a `room_follows` table + API.
- Search room tiles show "0" members until the room list is wired to live hub presence.
- `VoxSearch.onEnterRoom` not wired (needs room join bridge). Visitors screen shows the count only (its avatar row is hidden in the original UI).
- Birthday field in Profile Modify stays empty (server never returns birthday by design).

## Next
P9 continued: room list/create/join (v-home, mini-room) -> embedded room iframe <-> Socket.IO (seats, chat, gifts, members, voice client, games hooks) -> messages/DM -> SVIP/level/CP/inventory -> Firebase login. Then P10 screenshot diff, P11 scripts/docs, P12 ZIP.


## Session 3 — update 9 (P9: home room list / create / open bridged — REST only)
- Server: `roomListItem()` (pure, exported from routes/rooms.js, unit-tested) — list now includes `announcement`. Rooms API already enforces ONE open room per user (409 room_exists).
- Bridge: refreshRooms (GET /api/rooms, polled every 15 s while visible), createRoom (refreshes list before the page re-renders; maps 409), `window.VoxRoomsList`; localStorage `pingpong_open_room_v1` is now only a cache of MY open room, overwritten from the server on every refresh. `VoxSearch.onEnterRoom` now opens the host's room by id.
- Patches: 8 more (19 total). Home shows ALL open rooms (same card markup) with real host name and live member count; create goes through the server; tapping a card opens THAT room id (`window.VOX_ROOM_ID`); `ppRoomCfg` uses the opened room's name/host.
- `node scripts/verify-ui.js`: markup/CSS IDENTICAL to original (only script blocks changed).

## Tests (real results, this run)
- `npm test`: 126/126 pass. Syntax OK.
- e2e (Playwright, MOCK API): 29/29 — adds: home list from server (host, online count), create via server, second room refused (409), opening another room sets its id, tampered "my room" cache overwritten from server.
- UNVERIFIED unchanged (no Postgres/express/socket.io/LiveKit/Redis/SMS/Firebase here).

## IMPORTANT — what is still NOT real
The embedded room (iframe) still runs its OWN demo state (`vr_state_v2`: seats, chat, members, gifts, coins, games, PK, music…) and does not use the server yet. Opening a room shows the room UI, but seats/chat/gifts are not shared or server-backed until the next step (room iframe <-> Socket.IO bridge). Do not treat rooms as working until that step is done and tested.

## Next
P9 step: embedded room bridge — load socket.io client from /socket.io/socket.io.js; `room:join` on open; render seats/members/chat from server snapshot + events (`seats:sync`, `seat:update`, `chat:message`, `room:member-joined`, `gift:sent`, `wallet:changed`, `pk:update`, `luckybag:sent`, `rocket:launch`, `room:updated`, `room:closed`, `room:kicked`); replace demo handlers (takeSeat, leaveSeat, sendText, giftSheet send, lucky bag, PK, red packet, racing, settings) with server calls; remove fake names (NAMES/COLS) and `S.coins`. Tests: fake `io` injected in e2e (real Socket.IO transport stays UNVERIFIED).


## Session 4 — update 10 (verified state; room bridge: seats/members/chat + GIFTS server-backed)
- Verified at start (user asked to "start P3"): P3–P8b were ALREADY done in earlier sessions; nothing was re-written. Disk was ahead of this file again (room bridge files existed: vox-room.js, room-bridge.inc.js, roomPatches.js, room.e2e.js).
- Found 2 failing room e2e checks (13/15). Both were TEST defects, not product defects: (1) chat-injection test compared against 0 although the original UI already has <img>/<b> in #chat -> now compares to a baseline and asserts the literal text is shown; (2) `#btnPower` is an SVG (no .click()) -> dispatchEvent. Now 15/15.
- DONE gifts in the room: `giftSheet` Send -> `VoxRoom.giftSend` -> socket `gift:send` (client sends only giftId/qty/receiver + an idempotency key; server prices/charges/credits). Chat line + animations come ONLY from the server `gift:sent` broadcast (names rendered as text). Level-up message when the server-reported level changes after `wallet:changed`.
- DONE: `S.coins` setter is a no-op inside a live room (client cannot raise/lower its own balance; balance changes only from server responses).
- DONE: `/api/wallet` now returns `stats {gifted, received}`; `VoxApi.load()` maps them to PP.gifted/PP.rcvd so level badges come from the server (was local `lvAdd`).
- Patches: 35 (all match exactly once; build fails otherwise). `verify-ui.js`: markup/CSS IDENTICAL to original.
- Receiver check: gifts to a user need that user on a seat ("Choose someone on a seat"); non-catalog gifts (GIFTS has only lips/angel/dragon) show "not available yet".

## Tests (real results, this run)
- `npm test`: 128/128 pass (+1: wallet stats).
- e2e bridge (Playwright, MOCK API): 29/29. e2e room (MOCK API + FAKE Socket.IO): 19/19 (adds: gift payload/idempotency key/no local charge, server-broadcast effects + XSS-safe names, server refusals, S.coins locked).
- UNVERIFIED (unchanged): real Postgres, express runtime, real Socket.IO, LiveKit, Redis, SMS, Firebase.

## Still demo inside the room (each writes S.coins or uses Math.random; S.coins writes are now ignored in a live room, so these currently do NOTHING useful): red packet (envSheet), Level Up Racing (gameSheet), store frame purchase (storeOpen), Lucky Bag, rocket rewards, PK, "Receive Bd Reward" mail button (grants free diamonds client-side -> must be removed/disabled), Teen Patti/Greedy Baby client games.
## Next (in order): red packet + racing + store via REST; disable BD reward; lucky bag; rocket + PK events; Teen Patti/Greedy Baby client hooks; voice client (LiveKit); DM/messages; SVIP/level/CP/inventory; Firebase login; then P10 screenshots, P11 scripts/docs, P12 ZIP.


## Session 4 — update 11 (room bridge: red packet, racing, frame store; Bd reward disabled)
- DONE (client -> server, no local RNG / no local balance): red packet (`POST /api/games/red-packet`), Level Up Racing (`POST /api/games/race` with idempotency key), frame store buy/equip (`/api/store/frames*`; ownership + equipped frame loaded from the server on every join, local `S.inv`/`S.frame` overwritten).
- `VoxRoom.refreshWallet()` re-reads balance from the server after every money call; `wallet:changed` uses it too.
- "Receive Bd Reward" (client granted 60,000 free diamonds) is DISABLED in a live room (toast "not available yet"). OWNER DECISION: remove for good, or define a server-side reward rule.
- Patches: 40 (each must match exactly once). `verify-ui.js`: markup/CSS identical to the original.
- Correction to a mid-session suspicion: `pgWalletStore.listFrames` already maps to camelCase; no server change needed.

## Tests (real results, this run)
- `npm test`: 128/128. e2e bridge: 29/29. e2e room (MOCK API + FAKE Socket.IO): 25/25 (adds red packet x2, racing, store refused/buy/equip).
- NOT covered by a test: the disabled Bd-reward button (patch matched, behaviour not clicked in e2e).
- UNVERIFIED unchanged: real Postgres, express runtime, real Socket.IO, LiveKit, Redis, SMS, Firebase.

## OWNER DECISIONS pending
1. Racing payout table gives ~210% expected return (see docs/GAMES.md) — you lose money on every bet; confirm or change `racingPayouts`.
2. Gift receiver bean reward (seeded 1:1 with diamonds) and how users obtain diamonds (no recharge screen in the HTML; only admin adjust today).
3. Bd reward (above). 4. 7- vs 8-digit user IDs. 5. Firebase web config for Google sign-in (needed for logging in on a 2nd device).

## Next (still demo inside the room)
Lucky Bag (`luckybag:send` / `luckybag:sent`), rocket (`rocket:launch` events, remove rkWinners/Math.random), PK (`pk:*`), Teen Patti + Greedy Baby client hooks (they read/write `parent.S.coins` — now ignored in a live room, so they cannot pay out until wired), Lucky777/GreedyFarm tiles (open the racing sheet), music/video sync, voice client (LiveKit), DM/messages screen, SVIP/level/CP/inventory screens, Firebase login. Then P10 screenshot diff, P11 Termux/Railway scripts + docs, P12 ZIP.


## Session 5 — update 12 (room bridge: PK + Rocket server-driven)
- Verified at start (user said "start P3"): P3–P8b were already done; nothing re-written. 128/128 unit, e2e 29/29 + 27/27, UI markup/CSS identical, source/ byte-identical to the uploaded HTML (sha256 931ce599…). Disk was ahead of the status file again: the Lucky Bag client patch already existed (marked TODO by mistake).
- DONE PK (client): `pk:update` drives S.pk (mode, running, per-seat scores, team totals, result); open/start/end/close are server calls (host/admin enforced server-side); local PK end-by-clock disabled; local `pkAdd` disabled. Server now adds `serverNow` to PK payloads so the countdown matches the server clock (client offsets `endsAt`).
- DONE Rocket (client): `rocket:bar` sets the bar, `rocket:launch` queues server-chosen winner/tier (crypto RNG on the server); `rkWinners`/`rkAdd`/`rkGift` local logic disabled; `rkCredit` only marks the event shown (server already paid); join snapshot carries bar/target.
- Patches: 49 (each matches exactly once). `verify-ui.js`: markup/CSS IDENTICAL to original.

## Tests (real results, this run)
- `npm test`: 128/128. e2e bridge 29/29. e2e room (MOCK API + FAKE Socket.IO) 33/33 (adds 6: PK open/start/scores/server-decided end/close, Rocket bar+reward without local credit).
- UNVERIFIED (unchanged): real Postgres (all pg*Store.js, migrations 001–005), express runtime, real Socket.IO transport, LiveKit, Redis, SMS, Firebase.
- KNOWN LIMIT: a rocket event interrupted by a page reload is not replayed (events are broadcast once; reward is already paid server-side, only the animation is lost).

## Next (in order)
Teen Patti + Greedy Baby client hooks (read/write `parent.S.coins`; need JS-only edits inside the embedded game scripts + `/api/games/...` calls), music/video sync, voice client (LiveKit), DM/messages screen, SVIP/level/CP/inventory screens, Firebase login; then P10 screenshots, P11 Termux/Railway scripts + docs + Postgres integration test script, P12 ZIP.


## Session 5 — update 13 (Greedy Baby + Teen Patti: server-run in the room)
- NEW build step: `frontend/gamePatches.js` patches the JS inside the base64-embedded games (decode -> each find must match exactly once -> re-encode; build fails otherwise; canonical-base64 round trip is checked). Markup/CSS of the games are untouched. Total patches now 71 (49 room/outer + 22 game).
- Greedy Baby (GB_B64): in a live room the game polls `GET /api/games/greedybaby` (800 ms), bets via `POST .../bet` (idempotency key `gb-<24 hex>`), the server draws the winner and pays; the client only animates the server result; leave -> `POST .../leave` (refund). No client RNG, no local `rec`, `put` is a no-op in live rooms. Standalone (no live room) the original local game still runs.
- Teen Patti (TP_B64): same pattern against `/api/games/teenpatti` (+ `/bet`): pots, my bets, timer, top-3 bettors (real names/photos via safe /uploads path), cards (face-down until the server result), winner and payout multiple come from the server; demo bots, fake pots, fake online count (now = room member count), fake leaderboard names and the fixed 1,000,000 "jackpot" are OFF in a live room.
- verify-ui: markup/CSS IDENTICAL to the original.

## Tests (real results, this run)
- `npm test` 128/128; e2e bridge 29/29; e2e room (MOCK API + FAKE Socket.IO) 42/42 (+9: Greedy Baby x5, Teen Patti x4). One new test initially failed because of a wrong expectation in the TEST (online count compared with 2 instead of the real room member count) — corrected, not the product.
- UNVERIFIED (unchanged): real Postgres, express runtime, real Socket.IO, LiveKit, Redis, SMS, Firebase. The games' e2e use a MOCK of the REST endpoints (the real engines are unit-tested separately: teenPatti 8, greedyBaby 7).

## OPEN items created/confirmed by this step
1. Teen Patti "Ranking Jackpot" screen is EMPTY with jackpot 0 in a live room (the HTML data was invented). Needs an owner rule + a server endpoint (e.g. diamonds played per user per day from the ledger). Until then it shows no data (not fake data).
2. "Today win" in Teen Patti is a per-session counter (not persisted); "My records" in both games are local caches of server-confirmed results.
3. Teen Patti/GB results are polled (0.8 s). Socket events `tp:*`/`gb:*` exist on the server but are not used by these clients yet.
4. Lucky777 / GreedyFarm tiles (type 'g'): inspected — in the original HTML both simply open the Level Up Racing sheet (`gameSheet()`), which is already server-backed (racing, e2e covered). OWNER NOTE: they are placeholders for two games that do not exist in the HTML; racing expected return is ~210% (see docs/GAMES.md) — owner decision pending.

## Next (in order)
music/video sync, voice client (LiveKit), DM/messages, SVIP/level/CP/inventory screens, Firebase login, TP ranking endpoint; then P10 screenshots, P11 Termux/Railway scripts + docs + Postgres integration test script, P12 ZIP + clean extract/start.


## Session 6 — update 14 (DM + voice client)
- Verified at start: all earlier files intact (134 unit, e2e bridge 29, room 42; UI markup/CSS identical).
- DONE DM (room): `frontend/dmPatches.js` (6 patches, JS only): inbox lists server conversations (last real message instead of fixed reward text), opening a row opens the server-backed user chat, thread loads from `/api/messages/:id`, send goes through the server (bubble only after server accepts), live `dm:message` appends, peer text always escaped and never turned into an image. Image DMs are disabled in a live room (server has no image DM) — toast says so. "Customer service" row still shows "coming soon" (no support backend) = OPEN.
- DONE voice client: `public/js/vox-voice.js` (LiveKit browser SDK; loaded from `/vendor/livekit-client.umd.js`, served from node_modules by server/app.js; `livekit-client` added to dependencies). Bridge reports seat/mic/speaker state; client re-fetches a token when seat state changes (server sets publish permission from the seat), publishes mic only when seated + unmuted, mutes remote audio when room sound is off, reconnects with backoff, disconnects on leave/close/kick. Patches: 77 total.
- NOT verified: real LiveKit server/browser audio (tests use a FAKE LivekitClient); the exact file name `node_modules/livekit-client/dist/livekit-client.umd.js` after `npm install` (check on first install); owner not seated cannot speak (publish needs a seat).

## Tests (real results, this run)
- `npm test` 134/134; e2e bridge 29/29; e2e room 44/44 (MOCK API + FAKE Socket.IO + FAKE LiveKit; +1 DM, +1 voice). verify-ui: markup/CSS identical.

## Next (in order)
P11 Termux/Railway scripts + docs + Postgres integration test script; P12 ZIP + clean extract; then remaining room features (music/video sync, SVIP/level/CP/inventory, Firebase login, TP ranking).

## Session 7 — update 15 (verification + release-candidate ZIP)
- Verified at start (re-run): unit 134/134, e2e bridge 29/29, e2e room 44/44, verify-ui identical, screenshot diff 0 px (first screen), syntax OK.
- DONE: docs/TEST-RESULTS.md; TODO P10 closed; release-candidate ZIP `VoxLiva-RELEASE-CANDIDATE.zip` (no node_modules, no package-lock.json) built, extracted to a clean dir: npm test 134/134, syntax OK, verify-ui OK, `node server.js` stops with the expected FATAL (DATABASE_URL required) — real startup NOT tested (no express/pg installed here).
- Final name `VoxLiva-PRODUCTION-READY.zip` intentionally NOT used yet.

## Remaining before "production-ready" (in order)
1. On a networked host: `npm install` (commit package-lock.json) -> `npm run migrate` -> `npm run test:integration` -> `npm start` -> `npm run healthcheck`. Fix whatever fails.
2. Firebase client login (web SDK + config; server route /api/auth/firebase exists) — needs Firebase credentials.
3. Room features still demo-only: music/video sync, SVIP/level/CP/inventory screens, customer-service inbox, TP ranking jackpot (owner rule needed).
4. Postgres backup/restore script; real LiveKit/TURN/SMS/Redis tests; Termux run on a real phone.
5. Owner decisions: racing payout rate (~210%), Lucky777/GreedyFarm placeholders.


## Session 8 — update 16 (SVIP privacy toggles end-to-end)
- Verified at start: everything from Sessions 1-7 intact (134 unit, e2e 29 + 44, verify-ui identical). Nothing re-written.
- DONE: migration 006_privacy.sql; `GET/PATCH /api/users/me/settings`; server-side enforcement: Hide visitor records (no visit row), Avoid Disturbing (DM 403 `recipient_restricted` unless the recipient follows the sender; hub/app wiring `isFollowing`), Hide Online Status (omitted from room member list and join/leave events; user still sees self). Frontend: `VoxApi.loadPrivacy/setPrivacy` + 1 patch (build now applies 78 patches, each matching exactly once) so the three `.tg` toggles on v-svip persist and are restored from the server after reload. Markup/CSS untouched.
- LIMITS: (a) the original labels these SVIP2/SVIP4 privileges, but VoxLiva has no way to obtain SVIP -> toggles are open to everyone until the owner defines SVIP rules. (b) Hide-online uses the user snapshot taken at room join; a change applies from the next join. (c) Seated users are still visible on seats by design.

## Tests (real results, this run)
- `npm test` 138/138 (+4 privacy: defaults/validation, visits, DM restriction, room presence). e2e bridge 31/31 (+2: toggle saved server-side, restored after reload). e2e room 44/44. verify-ui: markup/CSS identical. Screenshot diff: 0 px at 390x844 and 360x740 (first screen). Syntax OK.
- UNVERIFIED (unchanged): real Postgres incl. migration 006, express runtime, real Socket.IO, LiveKit, Redis, SMS, Firebase.

## Still demo-only / open (next, in order)
1. Rankings screen (v-rank: Honor/Charm/Room x daily/weekly/monthly) — needs ranking endpoint from gift_transactions.
2. Level/Medal/Daily-reward screens (v-lvl, v-medal) — check-in API exists; verify wiring; medals need rules.
3. CP (v-cp), inventory (v-inv), customer-service inbox, music/video sync, TP ranking jackpot, Firebase login.
4. Postgres backup/restore script; run integration tests on a networked host.


## Session 9 — update 9 (verification + room follow + rankings bug fix + backup scripts)
- Verified at start (real runs): `npm run check` OK, `npm test` 149/149, bridge e2e 31/31, room e2e 44/44, `verify-ui` markup/CSS identical. NOTE: STATUS/TODO lagged the disk again (rank work existed on disk but TODO listed it open).
- FOUND + FIXED (real bug): `frontend/rankPatches.js` was NOT included in the build and `VoxApi.rankings` did not exist -> the v-rank screen still showed the HTML's demo names. Now: build chains rankPatches (91 patches total), `VoxApi.rankings` added, and the rank screen loads from `/api/rankings` only when it is opened (>15 s since last load) or a tab/period is clicked. `ppRenderRank` (called on every profile sync) no longer hits the network. New e2e checks cover this (36/36).
- DONE: Room follow (`#vu-rfollow`) is server-backed: migration 007_room_follows.sql, pg + memory store, profileService.followRoom/unfollowRoom/listFollowedRooms, routes POST/DELETE `/api/rooms/:id/follow`, GET `/api/users/me/following-rooms`, bridge patch + syncFollows rebuilds followed rooms from the server. +4 unit tests, +3 e2e checks.
- DONE: scripts/backup-db.sh, scripts/restore-db.sh (pg_dump custom format + uploads tar; restore requires --yes), docs/BACKUP-RESTORE.md.

## Tests (real results, this run)
- `npm test`: 153/153 pass. `node tests/e2e/bridge.e2e.js`: 36/36 (MOCK API). `node tests/e2e/room.e2e.js`: 44/44 (MOCK API + FAKE Socket.IO). `node scripts/verify-ui.js`: markup/CSS identical.
- UNVERIFIED (unchanged): real Postgres (all pg*Store.js, migrations 001-007, backup/restore), express/socket.io runtime, LiveKit, Redis, SMS, Firebase, `npm install`, Termux.

## Remaining (see TODO.md)
level/medal screens, CP, inventory (v-inv), music/video room sync, customer-service inbox, Firebase/Google login (needs owner's Firebase web config), Teen Patti ranking endpoint, second-device login (no login screen in the HTML), final integration run on a networked host, final ZIP rename.


## Session 10 — update 17 (verification + Level/Medal screens)
- User message said "start P3": verified instead that P3-P10 were already done (disk ahead of the conversation). Nothing re-written. Source HTML sha256 931ce599… matches the uploaded file.
- Verified at start (real runs): `npm run check` OK, `npm test` 153/153, bridge e2e 36/36, room e2e 44/44, `verify-ui` identical.
- FINDING: Level (v-lvl) and Medal (v-medal) are derived by the UI from `gifted`/`rcvd` totals, which the bridge already loads from the server (`/api/wallet` stats) -> level/medal ownership are server-driven. The only device-local part was the worn-medal selection (`PP.medals`).
- DONE: migration 008_medals.sql (`users.worn_medals JSONB`), `wornMedals` in GET/PATCH `/api/users/me/settings` (max 10, unique, strict id format, 5 unit tests), `VoxApi.setMedals`, `load()` takes medals from the server, patch on `mdToggle` (save to server, roll back on refusal). Build now applies 92 patches, each exactly once; verify-ui: markup/CSS identical.
- LIMIT: the server cannot check medal ownership (rules live in the HTML: thresholds on gifted/received); a modified client could store a medal id it has not earned. It only affects what that user's own medal slots show.

## Tests (real results, this run)
- `npm test`: 158/158. `node tests/e2e/bridge.e2e.js`: 39/39 (MOCK API; +3 medal checks incl. rollback and server-over-cache after reload). `node tests/e2e/room.e2e.js`: 44/44 (MOCK API + FAKE Socket.IO). `node scripts/verify-ui.js`: identical.
- A first e2e attempt failed because of two mistakes in the TEST (wiped the whole cache -> onboarding overlay; used medals the mock user does not own) — corrected in the test, product unchanged.
- UNVERIFIED (unchanged): real Postgres incl. migration 008, express/socket.io runtime, LiveKit, Redis, SMS, Firebase, `npm install`, Termux.

## Remaining (see TODO.md)
CP (v-cp), inventory (v-inv), music/video room sync, customer-service inbox, Firebase/Google login (needs owner's Firebase web config), Teen Patti ranking endpoint, second-device login, final integration run on a networked host, final ZIP rename.


## Session 11 — update 18 (verification + Customer service)
- User message again said "start P3": verified instead that P3-P10 already exist (disk ahead of the conversation); nothing re-written. Source HTML sha256 931ce599… matches the upload.
- Verified at start (real runs): syntax OK, `npm test` 158/158, bridge e2e 40/40, room e2e 44/44, verify-ui identical.
- DONE: Customer service (room inbox row). `SUPPORT_PUBLIC_ID` env -> `GET /api/support` (public card only, no visit recorded) -> bridge `VoxRoom.support` + `RT.openSupport` -> 1 patch: the row opens the normal server-backed DM chat with that account; unconfigured shows "Customer service is not available yet". Support staff answer by logging in as that account. No new tables, no UI change. Build now applies 94 patches (earlier note said 92; actual count by file is 23+37+12+22 = 94 incl. this one).
- FINDING v-inv: it is the Invite/Referral screen, not inventory. Not implemented on purpose (see KNOWN-LIMITATIONS): payout rules are huge, no recharge flow, no inviter field. Withdraw credits nothing. Static banner "Rishika has won 27020 diamonds" is original HTML and unchanged = OWNER DECISION.
- FINDING v-cp: shows only "You don't have CP yet" + Invite (no handler/picker in the UI). CP needs an owner-defined flow; not implemented.

## Tests (real results, this run)
- `npm test` 162/162 (+4 support). `node tests/e2e/room.e2e.js` 45/45 (+1). `node tests/e2e/bridge.e2e.js` 40/40. `node scripts/verify-ui.js`: identical. Syntax OK.
- One e2e failure on first run was a mistake in my NEW test (it re-clicked the mail button while the inbox sheet was still open); fixed in the test, product unchanged.
- UNVERIFIED (unchanged): real Postgres, express/socket.io runtime, LiveKit, Redis, SMS, Firebase, npm install, Termux.

## Remaining (see TODO.md)
Owner decisions: v-inv rules + banner, v-cp flow, SVIP rules, racing payout. Still to build: music/video room sync, Firebase web login (needs config), TP ranking jackpot rule, second-device login screen, final run on a networked host, ZIP rename.


## Session 12 — update 2026-11-16 (home UI + voice client hardening)
- Added server-driven premium Mine/Recent/Followed/Popular home rendering in `public/js/vox-home.js`; Create Room is hidden only when the server confirms the current user already owns an open room. Screenshot sample content was not copied.
- Added premium responsive room cards and Popular two-column cards; live room names/photos/host/member counts come from API data.
- Improved LiveKit remote audio element playback attributes and reconnect handling; refreshed circular seat surface. This is client hardening only, not proof of working real audio.
- Fixed room list refresh after profile hydration.
- Added two static home-layout tests; `npm test` now 164/164. Syntax and UI preservation checks pass.
- Playwright is now a devDependency and the e2e scripts no longer use an absolute machine-specific path. Browser E2E still cannot run until dependencies install; package registry access timed out.
- Recharge remains blocked pending owner-defined INR-to-Diamond packages and payment provider. No unauthenticated or fake wallet credit path was introduced.
- Real Postgres, LiveKit/TURN, Redis, SMS/Firebase and deployment are still UNVERIFIED. Do not label this build production-ready until the production checklist is completed.


## Session 13 — 2026-11-21 (audit candidate: voice + login-first)
- Baseline on the uploaded ZIP (real runs): `npm test` 164/169 (5 failing meshVoice tests), startup e2e 14/15, mesh-voice e2e 1/9, bridge + room e2e could not find rooms (tests used the old home markup).
- ROOT CAUSE of "users in a room cannot hear each other": without LIVEKIT_* the server answered `voice_unavailable` and the built-in mesh voice that the tests describe did not exist (no `voice:roster`, no `voice:signal`, no mesh client).
- DONE (server): `voice:roster` (members + speakers = seated AND un-muted, computed on the server), `voice:signal` (relay offer/answer/ICE to one target in the SAME room via its personal channel; sender id from the socket; 12 KB cap; 120/10 s rate limit), `voice:roster-changed` on every seat/member change; `voiceService.meshInfo` (STUN default + optional TURN, maxSpeakers/maxPeers); POST /api/rooms/:id/voice returns `mode: 'mesh'` when LiveKit is not configured (or VOICE_PROVIDER=mesh), `mode: 'livekit'` otherwise. New env: STUN_URLS, MESH_MAX_SPEAKERS, MESH_MAX_PEERS.
- DONE (client): `public/js/vox-voice.js` mesh mode (deterministic initiator = smaller id, no offer glare; speakers connect to all members, listeners to speakers only; mic only while the server roster lists you as speaker; mute/leave closes links; reconnect + 6 s roster refresh; autoplay fallback on first tap). `VoxRoom.on()` added to `vox-room.js`. LiveKit path unchanged.
- DONE (login-first): when a session exists but no profile is cached, the login wizard is dismissed only after the server confirms the session (it used to stay on top). Fresh device / expired session / stale demo cache still open on the LOGIN page and walk country -> profile -> ID -> Home.
- FIXED (real bug): after the user's own room was closed, the home "Create Room" button stayed "Room Created"/disabled; `vox-home.js` now restores it.
- Tests: e2e selectors updated to the new home markup (`#other-room-list .vox-room-card`); `test:e2e` now also runs startup and mesh-voice.

## Tests (real results, this run)
- `npm run check` OK. `npm test` 169/169. startup e2e 15/15, bridge e2e 40/40, room e2e 45/45 (MOCK API / FAKE Socket.IO), mesh-voice e2e 9/9 (REAL WebRTC between two headless Chromium pages with a fake microphone; audio level measured at the listener). `node scripts/verify-ui.js`: markup/CSS identical.
- UNVERIFIED (unchanged, no network here): `npm install`, real Postgres + migrations, real Express/Socket.IO runtime, mesh voice across two real phones/networks (needs TURN for strict NAT), LiveKit, Redis, SMS, Firebase, Termux/Railway.
- Mesh limits: audio is peer-to-peer, so cost grows with speakers x listeners (defaults: 6 speakers, 20 peers). For large rooms use LiveKit.

## 2026-12-19 — frame auto-fit, compact tags, admin session guard
- DONE: measured geometry for Seller Treasure + Super Admin Gorilla (migration 910); automatic frame fitting on SVGA upload (`server/assets/svgaFrameFit.js`); compact Admin/Seller tags (`public/js/vox-tags.js`); admin panel router/logout guard (`public/admin.html`). Details: CHANGELOG-2026-12-19-FRAME-AUTOFIT-TAGS-ADMIN-SESSION.md.
- Tests (real run): `npm run check` OK, build 224 patches, verify:ui OK, `npm test` 607/607. UNVERIFIED: real device look, real PostgreSQL migrate, real browser admin login/logout.
