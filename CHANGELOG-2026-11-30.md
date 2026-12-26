# VoxLiva — Custom Video Gift system 2026-11-30

New: admin-uploaded 7–10 s video gifts. Admin panel (Gift Management → Custom Video Gifts) to add / edit / enable / disable / delete; gifts appear in the users' Gift Box (Customized tab) with framed thumbnail, name and diamond price; the server charges the sender; the real video plays full-screen for everyone in the room (every charged gift plays in order, hard stop at duration + 0.7 s, falls back to muted if the browser blocks sound).

Files: `database/migrations/012_custom_video_gifts.sql` (**run `npm run migrate`**), `server/gifts/customGift.js`, `server/routes/customGifts.js`, small edits in `server/app.js`, `server/routes/admin.js|wallet.js`, `server/services/walletService.js`, `server/wallet/pgWalletStore.js`, `server/sockets/hub.js`, `public/admin.html`, `public/js/vox-room.js`, `frontend/room-bridge.inc.js`, `frontend/customGiftPatches.js`, `scripts/build-frontend.js`; `public/index.html` rebuilt with `npm run build:frontend`.
Tests: `tests/customGift.test.js`, `customGiftClient.test.js`, `customGiftHub.test.js` (all 260 tests pass; `verify:ui` still reports markup/CSS identical).

Not verified here (no PostgreSQL / browser / phone in the build sandbox): the new SQL, a real upload through Express, real MP4 playback and the look of the Gift Box on a phone.
