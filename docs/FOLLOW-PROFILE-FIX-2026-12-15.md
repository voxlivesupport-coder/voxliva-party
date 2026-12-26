# Room profile / Follow / Ranking fix — 2026-12-15

## Root cause
The profile opened from a room seat was drawn by the ORIGINAL room prototype code, never connected to the server:
- Followers = hash of the name (`x%500`), Following = `(x>>3)%30`, Visitors = `20+(x>>5)%400` -> invented numbers (and the negative values in the screenshots).
- The photo was never drawn (only the first letter).
- Follow was kept in the browser (`S.fl`), so the database never saw it and no list could show the person.
- Room ranking rows only had a display NAME (no user id, no photo), grouped by name.

## Fixed
- Seat popup, full profile, room chat card: real name, photo, bio, gender, Followers / Following / Visitors from the database; Follow / Unfollow saved on the server.
- Tap Followers / Following on any profile -> real list (new design: round photo, name, bio line, yellow "+ Follow" / grey "Following"). Tap a row -> that person's profile.
- Room Ranking: every row carries the sender's id + photo; tap -> real profile -> Follow / Unfollow, Followers / Following lists. Rows are per user (same display name no longer merged).
- Real-time: `follow:changed` refreshes every open profile/list in the room (and other devices).
- Main app Followers / Following screen restyled to the same design; each row shows the server follow state.
- Gift-video failures are no longer silent (toast with the browser's error code).

## Server (no migration, no data touched)
- `GET /api/users/:id/followers`, `GET /api/users/:id/following` (rows: bio, isFollowing, isMe; total). `/api/users/me/followers|following` return the same fields.
- `GET /api/users/:id?peek=1` reads without recording a visit (live refresh, list buttons, seat popup). Only opening the full profile counts as a visit.
- `visitors` COUNT is now public (list stays private to the owner). This changes an earlier privacy decision; test updated.
- Ranking snapshot rows: `[name, diamonds, time, publicId, photo]`.

## Files
server/auth/pgProfileStore.js, server/services/profileService.js, server/routes/users.js, server/sockets/hub.js, server/wallet/pgWalletStore.js,
frontend/room-profile.inc.js (new), frontend/realProfilePatches.js + .json (new), frontend/room-bridge.inc.js, scripts/build-frontend.js,
public/js/vox-follow.js, public/index.html (rebuilt),
tests/follow-profile.test.js (new), tests/profile.test.js, tests/helpers/memoryProfileStore.js, tests/helpers/memoryWalletStore.js.

## Tested here
npm run check, npm run build, npm test = 427/427 (in-memory stores + the REAL built room code run in a sandbox with a stubbed server).
NOT tested here (no browser / PostgreSQL / phone): the on-screen look, taps, the real-time update across two phones, the PostgreSQL query `followingAmong`.
