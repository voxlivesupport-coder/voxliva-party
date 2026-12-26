# 2026-12-19 — Room user card (seat tap) redesigned from the reference screenshots
- New card (frontend/user-card.inc.js, wired by frontend/userCardPatches.js): avatar + equipped frame overlapping the sheet top, name + gender, Lv pill + role pill (Owner / Admin / Member), "Id | N Followers", Profile / Chat / Mention, bottom bar Follow | Send Gifts. No CP section.
- Owner/admin viewers also get the moderation grid (Ban Chat, Kick 1 hour, Block, Mute Voice, Remove Mic, and Set/Remove Admin for the owner). Normal users see no moderation. Owner/admin targets cannot be moderated.
- Tapping MY OWN seat (numbered seat or owner top seat) shows the same card with Profile + Leave the seat.
- Role pill is read from the live room member list (was the stale seat copy -> Admin/Member flipping). Frame falls back to the server active-frame map (was missing sometimes).
- Fixed: Block in the old popup called a function that did not exist (`__rt.blockUser`); the new card calls VoxRoom.blockUser.
- Local "Mute Voice" for normal viewers is NOT included: there is no per-listener mute in the voice code (not faked).
- Tests: tests/userCard.test.js. NOT verified on a real phone (no browser here).

## Teen Patti fit (same day)
- Scaled game was centred by the page's flex layout, so the widened box overflowed on BOTH sides: left part cut off, empty strip on the right. The auto-fit now left-aligns the game (`align-self:flex-start`, margin 0) and hides page overflow, so it fills the panel width and height exactly (frontend/gamePatches.js, test in tests/seatFrameTpFit.test.js). Not checked on a real phone.

## Animated GIF in profile picture, profile background and room theme (same day)
Causes found:
1. The shared photo picker (room picture / theme / badge) and the sign-up photo picker redrew every image on a canvas and saved a JPEG -> a GIF became one still frame. They now pass a GIF through untouched (frontend/gifPatches.js).
2. The server refused `.gif` for room theme / badge / cover (`ROOM_PHOTO` allowed jpg|png|webp only) -> a GIF room theme could never be saved. Server (roomService.js) and client (room-bridge.inc.js) now allow gif.
3. Phone GIFs are often 5-8 MB but the cap was 5 MB (body parser 6 MB) -> upload failed with a generic error. Cap is now 8 MB (UPLOAD_MAX_BYTES default, .env.example), body parser 9 MB, and the picker shows "That GIF is too large (max 8 MB)" before uploading. If your .env sets UPLOAD_MAX_BYTES, change it too.
Profile edit avatar and profile background already skipped the canvas for GIF; they were blocked only by the size cap.
Tests: tests/gifUploads.test.js. NOT verified on a real phone (animation playback / real upload).
