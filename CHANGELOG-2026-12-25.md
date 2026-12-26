# 2026-12-25
- First Google login now restarts the page signed in (live socket, frames, home lists were started without a session) and opens Popular.
- Name-only accounts (/api/auth/device-register) are OFF when NODE_ENV=production unless AUTH_ALLOW_DEVICE_ACCOUNTS=true; .env.example sets false (signup Diamonds could be farmed by script).
- seed-admin refuses the default test password when NODE_ENV=production.
- Browser tests (startup, bridge, room) updated to the current UI: Google login, new Home tabs, new store frame, new Greedy wheel.
Verified: unit tests, build, 4 browser suites against a MOCK API / fake Socket.IO.
Not verified: PostgreSQL, npm install, real server start, Firebase, LiveKit, real devices, Android build.
- v2: profile badges sit in equal slots (3 per row), Seller picture trimmed, Admin ribbon fits its slot (public/js/vox-tags.js).
- v3: badges are small like the level badge and never stretched; the empty 'SIP Membership' button is removed (SIP shows only for members).
- v4: self gifting allowed (migration 911, seat picker 'Me', 'Gift myself' button); sellers can recharge their own ID.
- v5: no SIP badge under seats (shown on the user card); user card has one tidy badge row (SVIP, level, Seller/Admin, role); tapping the host in another room no longer shows the viewer's own level.
- v6: old level badge art removed; owner's 11 animated badges (public/assets/levels), real level number written live on every badge, also on other users' profiles.
- v7: gift reply no longer waits for level refresh; gzip + asset caching; room chat keeps last 150 messages; Account page shows the Google address.
- v8: other profiles show the real photo (default silhouette, no emoji); Room button only while the user is in a room; new accounts fill name, date of birth and country.
