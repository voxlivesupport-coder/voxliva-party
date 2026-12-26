# 2026-12-06 — requested fixes (audit + changes)

## Already correct in the code (verified, tests added, not rewritten)
1. Seat "Admin" label: removed from the built page (roomPatches.js); role/permissions untouched.
2. Frame ownership: server stores it per user_id (user_frames, frame_purchase_events, users.equipped_frame); the Store reads only the server; buy/equip/renew affect one account. frameOwnership tests were calling the wrong service and are fixed.
6. Admin powers: every moderation call re-reads the role from the DB (no cached admin session). Revoking an admin stops kick / chat-ban / remove / lock at once. Owner cannot be moderated; only the owner manages admins and closes the room.
7. Profile popup: shows that user's real DP and only that user's active frame, inside the popup only.

## Changed
- Seat frame + avatar: scale 0.9 -> 0.82 (frame follows the avatar; own seat box 115px at 20.5px) — public/js/vox-frame.js, frontend/seatSizePatches.js.
- Settings (outside the room): Terms / Privacy Policy / Refund / About open real pages; Contact Us, Help > Customer Service and My Feedback show the configured support account (ID + Copy); Account rows and SVIP privilege rows answer honestly (no fake success) — frontend/settingsPatches.js. Clean Cache, Privacy Settings, Logout and the SVIP toggles were already real.
- Voice: mesh peers are rebuilt when the network comes back or the app returns to the foreground — public/js/vox-voice.js. WebRTC/LiveKit design unchanged.
- Frames are drawn only on room seats (not home, Me, lists) — vox-frame.js, frameDisplayPatches.js.
- Tests: new tests/requestedFixes-2026-12-06.test.js; fixed stale tests (frameOwnership, frameSeatAlignment, rooms "admin can close room" which contradicted the owner-only rule).

## NOT verified here
Real phone/Android rendering, real PostgreSQL run, live multi-device voice (needs two phones), legal page wording (drafts - please review).
