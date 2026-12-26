# 2026-12-19 — block, DM photo/voice, GIF + profile background, real ping, follow-list, recharge refresh
Run `npm run migrate` (new migration 029) before starting the server.

- Ping: room header shows the real socket round trip to the server (`net:ping`, no flood cap); `--ms` while offline. Demo "32ms" removed.
- Block: real user-level block (`user_blocks`, POST/DELETE /api/users/:id/block, GET /api/users/me/blocked). A blocked user is removed from the blocker's rooms at once and cannot enter them (or DM the blocker) until unblocked. DM menu "Block" now calls it.
- Private inbox: photos and voice messages (POST /api/messages/:id/media; file signature checked; voice 1-120 s).
- Profile: GIF avatars accepted; profile background picture (PUT/DELETE /api/users/me/background), changed next to the avatar in Profile Modify, shown on own and other profiles.
- Follow list: tapping a followed user always opens their profile (falls back to the follow cache / server when the user is not in the local directory).
- Recharge: approved manual recharges push `wallet:changed`; the app also re-reads the balance when it returns to the foreground.
- Tests: 569 unit tests pass, verify:ui matches baseline. tests/e2e/* fail identically on the original ZIP in this environment (onboarding step not visible), not caused by these changes.
