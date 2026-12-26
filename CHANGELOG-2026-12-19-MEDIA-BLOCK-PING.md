# 2026-12-19 — GIF/background profile, DM photo+voice, real block, real ping, follow-list fix

Run `npm run migrate` (new migration 029), then `npm run build`.

- Profile: GIF avatars accepted (signature-checked). New profile background picture: edit-profile row under the avatar,
  `PUT/DELETE /api/users/me/background`, shown on own and other users' profile headers (`backgroundUrl`).
- Private inbox: photo and voice messages (`POST /api/messages/:id/media?kind=image|voice&durationMs=`), validated by file
  signature, stored under /uploads; chat shows photo bubbles and a play button for voice. Mic = tap to record, tap again to send (max 60 s).
- Block: `user_blocks` table; `POST/DELETE/GET /api/users/:id/block`, `GET /api/users/me/blocked`. A blocked user cannot enter any room
  of the blocker (until unblocked), is removed from the blocker's rooms at once, and cannot DM the blocker. The Block entries in the chat,
  inbox and profile-card menus now call it (tapping again offers Unblock).
- Ping: the room header no longer shows a fixed "32ms"; it shows the measured socket round trip (median of last 5, every 3 s;
  green <=80, amber <=200, red above, "--ms" offline). Server: `net:ping` (outside the flood limiter).
- Follow list: a followed user who is not yet in the local directory now opens their profile instead of doing nothing.
- Wallet: manual-recharge approval pushes `wallet:changed`; the balance is also re-read when the app returns to the foreground.
- Tests: GIF is now accepted (old test updated); new tests in tests/media-block.test.js (569 pass).
- Known: `npm run test:e2e` fails at the onboarding country picker both before and after this change (pre-existing).
