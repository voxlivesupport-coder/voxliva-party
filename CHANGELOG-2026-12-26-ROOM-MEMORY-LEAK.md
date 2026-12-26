# Room memory leak fixes (2026-12-26)

## Fixed
- vox-frame.js: each room visit left a callback in the parent page's list, keeping the old room page in memory.
- room-profile.inc.js: each visit that opened a profile added another `follow:changed` socket listener.
- room-bridge.inc.js: speaking/emoji listeners were created once by the first room page and never released; now added and removed per visit.
- vox-room.js: added `off()`.
- vox-tags.js: animation players of removed admin tags are now stopped.
- tests/stepup.test.js: expected text updated for `godOfPowerSet` (test was stale, the guard was present).

## Verified
- Syntax check; 636/636 unit tests; embedded room scripts parse.
- tests/room-leak.test.js (simulated window, not a browser).

## Not verified / not done
- No browser, Android, PostgreSQL, Redis, Socket.IO or voice testing. No before/after memory measurement.
- `npm run build` still fails at verify:ui, as it did before this change.
- Security, database, API, WebRTC, Android wrapper and Railway audits are not done.

## Rebuild
`npm run build:frontend` (public/index.html is already rebuilt).
