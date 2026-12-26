# 2026-12-18 — Animated seat emoji (Lottie)

## What changed
- OLD emoji removed completely: the 24 unicode emoji list, the old emoji panel (`.emo` css + click code) and the code that posted an emoji into the chat.
- NEW: the 44 supplied Lottie JSON emoji (`emoji_5.zip`) are in `public/assets/emoji/<code>.json`.
- Emoji button now opens an animated picker (previews animate only while visible, so the phone stays smooth).
- Only a user who SITS on a seat (numbered seat, or the owner's top seat) can show an emoji. Not seated -> toast "ইমোজি দেখাতে আগে সিটে বসুন" and nothing is sent.
- The emoji plays on top of THAT user's avatar for ~3.8 s, then fades out. Everybody in the room sees it, including the sender. Sending a new one replaces the user's previous one. It follows the avatar if seats move (PK / video mode).
- Nothing is posted to the chat any more.

## Files
- NEW `server/config/emojiCatalog.js` (allowed codes), `public/assets/emoji/*.json` (44), `frontend/emojiPatches.js`, `scripts/vendor-lottie.js`, `tests/animatedEmoji.test.js`
- `server/sockets/hub.js`: new socket event `voice:emoji` — seat required, code must be in the catalog, max 6 per 10 s per user, user id taken from the socket (cannot be spoofed).
- `public/js/vox-room.js`: `VoxRoom.emoji(code)`.
- `frontend/room-bridge.inc.js`: picker + overlay + receiver. `frontend/roomPatches.js`: old emoji->chat patch removed. `scripts/build-frontend.js`: registers `emojiPatches`.
- `package.json`: `lottie-web@5.12.2` dependency; postinstall also runs `scripts/vendor-lottie.js` (copies the player to `public/js/lottie.min.js`; falls back to the jsDelivr copy). `scripts/termux-start.sh` updated.
- No DB migration needed.

## After unzipping on Termux
    npm install --omit=dev      # installs lottie-web and copies public/js/lottie.min.js
    npm run build:frontend && npm start
(or just `bash scripts/termux-start.sh`)

## Verified here / not verified
- Verified: `npm run check`, `build:frontend`, full test suite (463 pass), the server rules and client seat rules in tests.
- NOT verified: the real on-screen Lottie rendering (the sandbox has no network, so `lottie-web` could not be installed and no browser test was possible). Please test on your phone: join a room, take a seat, tap the emoji button.
