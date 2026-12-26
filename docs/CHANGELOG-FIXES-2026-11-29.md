# VoxLiva fixes — 2026-11-29

- Removed the Invite Friends entry from the Me/profile menu.
- Room cover photos are now included in the room-list client model and take priority in room cards, so the uploaded room image remains visible after leaving and reopening the room.
- Added owner-only room-admin assignment/removal from the online member list and seated-user profile card. The socket handler persists the role server-side and broadcasts role changes; ordinary members cannot assign admins.
- Room admins can now close/control the room when the owner is absent, while only the owner can appoint/remove room admins and occupy the owner top seat.
- Replaced the default profile emoji with a white person silhouette icon.
- The owner top-seat name is hidden whenever the owner is not actually occupying the top seat.
- Added LiveKit audio mixing so room music can be published to listeners as well as the existing mesh voice mode; music can still publish if microphone permission is denied.
- Added tests for owner-only admin assignment/broadcast and admin control when the owner is absent.

## Verification

- `node scripts/check-syntax.js`: passed.
- `npm run verify:ui`: passed; frontend source build preserves the expected markup/CSS contract.
- `npm test`: 243 tests passed.
- `npm run test:e2e`: not run successfully in this environment because the configured Playwright module (`/opt/npm-tools/node_modules/playwright`) is unavailable.

## Deployment note

Live room audio requires a working voice provider configuration. The default LiveKit provider still requires valid `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` (and TURN configuration is recommended for reliable mobile/NAT connectivity). Mesh mode is available with its existing peer/speaker limits.
