# TODO (ordered)
- [x] P1 Analysis, FEATURE-INVENTORY, MODULES-TAKEN/EXCLUDED
- [~] P2 Skeleton: done except routes mount, public/index.html copy, install scripts
- [x] P3 Auth (unit-tested; Pg store UNVERIFIED)
- [x] P4 Profile, photo upload, search, follow, visitors (unit-tested; Pg store UNVERIFIED)
- [x] P5 Rooms, seats, presence, chat, reconnect grace, Socket.IO hub (unit-tested; Pg store + real Socket.IO UNVERIFIED)
- [x] P6 Wallet ledger + exchange + gifts (walletService + gift:send socket; concurrency/idempotency unit-tested; Pg SQL UNVERIFIED)
- [x] P7 Voice: LiveKit token (own HS256 JWT), TURN static/shared-secret, seat-derived publish permission + live UpdateParticipant (unit-tested; real LiveKit server UNVERIFIED; Agora NOT implemented — LiveKit only)
- [~] P8 Games: DONE red packet, racing, lucky bag, rocket, PK, frames store, gift stats (unit-tested). P8b: Teen Patti server engine DONE (8 tests); Greedy Baby engine DONE (7 tests). Lucky777/GreedyFarm tiles ('g') still to inspect. Ludo = client-only, no stakes.
- [~] P9 Frontend bridge: DONE onboarding, profile, search, follow, room list/create/open, room seats+members+chat+GIFTS (server-backed; 35 patches; unit 128, e2e 29+19 on MOCKS). room DONE also: red packet, racing, frame store, Bd-reward disabled (e2e room 25/25). room also DONE: lucky bag, rocket, PK (e2e room 33/33). Greedy Baby + Teen Patti DONE (e2e room 42/42; TP ranking jackpot empty = OPEN). Lucky777/GreedyFarm tiles = racing sheet (server-backed). DM DONE (e2e mock). Voice client DONE (e2e fake LiveKit). SVIP privacy toggles DONE (session 8). rankings (v-rank) DONE + e2e (session 9), room follow DONE (session 9). Level/medal screens DONE (session 10: level+medals derive from server gifted/received totals; worn medals saved on the server). Customer service DONE (session 11). OWNER DECISION: v-inv (invite/referral) + v-cp. TODO: music/video sync, Firebase login, TP ranking endpoint
- [x] P10 UI preservation: byte check pass + first-screen pixel diff 0 (room screens not pixel-compared)
- [~] P11 scripts/docs written; docs/TEST-RESULTS.md done; UNVERIFIED on real Termux/Railway; backup/restore scripts added (session 9; real dump/restore UNVERIFIED)
- [~] P12 release-candidate ZIP built + clean-extract unit/ui checks; FINAL name VoxLiva-PRODUCTION-READY.zip withheld until Postgres integration + npm install + startup pass on a networked host
- [x] Session 13: built-in mesh voice (server + client, real-WebRTC e2e), login-first wizard fix, Create Room button reset, e2e refreshed
- [ ] OWNER: test voice on 2 real phones; set TURN_URLS for strict NAT; run integration on a networked host (npm install, Postgres, Socket.IO)
- [x] Session 14 (2026-11-23): owner top seat (single ID), roles, shared YouTube video, music mixed into voice, roster push, ghost-room fix. See docs/CHANGELOG-2026-11-23.md
- [ ] OWNER: run `npm run migrate` (009), test music + YouTube + seat moves on 2 real phones

- [x] 2026-12-01: Star Fruit Wheel integrated with server-authoritative virtual-Diamond wallet, shared ranking and records; 272 unit tests pass. PostgreSQL and phone/browser e2e still pending.

- [x] 2026-12-19: Seller/Gorilla frame gap fixed (migration 910), SVGA frames auto-fit on upload, compact profile tags, admin panel session guard
- [ ] OWNER: run `npm run migrate` (910), check Seller + Admin frames and the Admin/Seller tags on the phone, log in/out of the control panel and report any function that still fires by itself (module name)
- [ ] LATER: auto-fit for plain .svg frames (needs a rasteriser)
