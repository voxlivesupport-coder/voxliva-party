# 2026-12-05b — Frame Shop "Connect to the server to purchase this frame" fix

Root cause: the Frame Shop (inside the room iframe closure) tested `window.RT && RT.buyFrame`.
`RT` is declared with `var` inside that closure (exposed only as `window.__rt`), so `window.RT`
was always undefined. The Buy/Equip click handlers therefore never called the server and always
showed the false connection toast. The server, routes, parent bridge and migration were fine.

Changes
- frontend/roomPatches.js: 3 patches (Buy, Equip/Remove, expiry refresh) now use `typeof RT!=='undefined'&&RT...`.
- frontend/room-bridge.inc.js: rtFail logs the real error to the console and shows specific messages
  (insufficient diamonds, expired/not-owned frame, session expired); loadFrames logs failures.
- tests/premiumFrame.test.js: regression test. public/index.html rebuilt.

Verified here: build OK, syntax check OK, tests/premiumFrame.test.js 3/3.
NOT verified here (no network, no PostgreSQL, no node_modules): server start, DB purchase/ledger/expiry,
multi-user rendering, SVGA playback, full `npm test`. Run these in Termux.
