# 2026-12-19 — Other-user profile layout + Emerald/Golden Ring seat sync
- public/js/vox-frame.js: room iframe now shares the parent's FRAMES table (catalog frames were unknown inside the iframe after rejoin).
- Profile page (#v-user): fixed header, independent scrolling body, fixed Follow/Chat bar (frontend/userProfilePatches.js, public/js/vox-userprofile.js).
- Server: GET /api/users/:id now also returns medals, gifts (received totals), vehicle (equipped). Read-only; no data changed.
- public/js/vox-seller.js exports VoxDm.open for the Chat button.
- Tests: tests/frameSharedAcrossIframe.test.js, tests/userProfileLayout.test.js (584/584 unit tests pass). NOT tested: real device, real Postgres.
