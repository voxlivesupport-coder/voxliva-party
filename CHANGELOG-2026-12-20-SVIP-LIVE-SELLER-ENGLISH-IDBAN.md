# 2026-12-20 — SVIP live tags, English Seller Center, working ID Ban page
Run `npm run migrate` (new 032_svip_tag_names.sql), then `npm run build`, then restart.

## 1. Seller Center = 100% English
Client (public/js/vox-seller.js), seller service messages, route errors: no Bengali left. Currency shown as `BDT`, dates `en-GB`.

## 2. SVIP tags live in the room
- Every seat shows the SVIP badge (your artwork sip-1..7.png) under the name; the name takes the tier colour and, if animation is on for that tier, a restrained shimmer.
- Tag follows the recharge total automatically (existing SIP thresholds); a new recharge that reaches the next tier upgrades the tag at once.
- Everyone in the room sees the change live (member + seat refresh) and a "<name> reached SVIP n!" celebration with the badge; the user gets it even outside a room.
- Fix: live member cards were built from a user row without SIP columns, so SIP vanished on every live refresh — `findByPublicId` now joins the tag.
- Tag names renamed SIP n -> SVIP n (only if an admin had not edited them). SVIP 8 has no artwork yet: shows a text tag.
- Files: frontend/room-bridge.inc.js, frontend/sipRoomPatches.js (new), scripts/build-frontend.js, public/js/vox-room.js, server/sockets/hub.js, server/sip/sipService.js, server/app.js, server/auth/pgProfileStore.js, database/migrations/032_svip_tag_names.sql

## 3. Admin Panel: ID Ban / DP Ban
"ID Ban Management" and "DP Ban Management" were hidden/dead modules ("not connected"). Now real pages: ban by 8-digit ID + reason, list of banned IDs, Unban. Same server action as User Management (immediate logout, admin accounts and yourself protected).
- Files: public/admin.html, tests/seatFrameTpFit.test.js

## Tests
`node --test tests/*.test.js`: 628/628 pass (5 new in tests/svipLive.test.js). NOT run: PostgreSQL migration/runtime, real phone/browser.
