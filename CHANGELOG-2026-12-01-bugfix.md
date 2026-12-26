# VoxLiva bug-fix pass — 2026-12-01

Reported: Create ID fails, Create Room fails, profile picture problems.

## Root causes found and fixed
1. **Database schema not updated (Create ID / Create Room).** `server.js` never ran migrations. A database missing
   migration 005 (birthday/gender columns) breaks Create ID; one missing 009 (seat 8, owner top seat) breaks Create Room,
   because new rooms insert 9 seats. The server now applies missing migrations at start (advisory-locked, recorded,
   never re-run, `AUTO_MIGRATE=false` to disable). A migration failure is logged and the server still boots.
2. **Profile photo upload rejected silently.** The upload routes only read `image/jpeg|png|webp` bodies; phones also send
   `image/jpg`, `image/heic`, an octet-stream or an empty type, so the body was never read ("No image data").
   Routes now read any `image/*` / `application/octet-stream` body; the real file signature (JPEG/PNG/WebP) is still checked.
3. **Photo chosen during Create ID was not downscaled** and failed silently if over 5 MB. It is now resized (max 1024 px) like the
   profile-edit upload, and goes through the authenticated `api()` helper (token refresh works).
4. **"You already have an open room"** gave no way to reach that room. The error now carries `roomId`.
5. **Every authenticated request UPDATEd the user row** (admin allow-list bootstrap), locking the row. It now writes only when a
   promotion is really needed.

## Files changed
server.js, scripts/migrate.js, server/auth/pgStore.js, server/routes/users.js, server/routes/rooms.js,
server/routes/adapter.js, server/services/roomService.js, server/services/photoService.js, public/js/vox-api.js,
.env.example, tests/fixes-2026-12-01.test.js (new)

## Verified here
- `npm test`: 280 passed, 0 failed. `npm run check`: Syntax OK. `npm run verify:ui`: markup/CSS identical.
- Browser e2e with mock API: startup 15/15, bridge 40/40, mesh-voice 9/9.

## NOT verified here (cannot run in this sandbox)
- Real PostgreSQL (migrations, createUser, createRoom), real Express/Socket.IO runtime, real phone upload. Test on Termux.
- `tests/e2e/room.e2e.js`: 6 failures that exist in the uploaded ZIP too (5 old Greedy Baby UI checks that no longer match the
  Fruit Wheel game, 1 fake-LiveKit voice check). Not changed in this pass.

## Added after the first test on a phone ("Something went wrong" on Create ID)
- `npm run doctor` (scripts/doctor.js): checks .env, scrypt, upload folder, database connection, migrations and columns, then runs the
  REAL Create-ID, Create-Room and profile-photo SQL inside a transaction that is always rolled back. Prints PASS/FAIL with the exact reason.
- `EXPOSE_ERRORS=true` (in .env.example, testing only): the app shows the real reason after "Something went wrong". Ignored in production.
