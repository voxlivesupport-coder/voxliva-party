# VoxLiva — 2026-12-02: stale-build fix, room wallpaper/icon kept on the server, "my result" in Top 3

## 1. Empty gap above the Fruit Wheel (your screenshot)
The screenshot showed the OLD layout (diamond bar pushed down, blank blue band, TOTAL WINNING covering the wheel). The current game file
(`source/games/game_greedy_updated.html`) already fills the whole 360x530 frame (scaled x3) with no gap — verified again in a browser at
360x530, 320x480 and 412x640 and inside the real room page. The phone was most likely showing a CACHED page: the server sent
`index.html` with max-age 1h and `/js/*.js` with 24h.
Fix: `server/app.js` now sends `Cache-Control: no-cache` (ETag revalidation) for html / js / css, so a new ZIP shows up immediately.
First time after updating: close the tab (or clear site data for 127.0.0.1:3001) once.

## 2. Top 1 / 2 / 3 when betting is closed
Already in the build (red + gold popup, real name, real photo, winning item, Diamond payout). New: a line at the bottom with YOUR result for the
round — "You won 💎X", "You didn't win this round" or "You didn't bet this round" (computed from your own chips x the winning multiplier,
the same formula the server pays with).

## 3. Room data no longer resets when you leave the room
Cause: your own picture used as room background (and a picture room icon) was only kept in the browser, and every time the room opened the
server's default theme replaced it. Now:
- `PUT /api/rooms/:id/photo?kind=wallpaper` stores the picture and writes it into the room's `theme`; `?kind=badge` does the same for the room icon.
  (No default `kind` = cover photo, as before.) Theme / badge accept only a preset key, an emoji, or a server upload path `/uploads/<32 hex>.jpg|png|webp`
  — external URLs, `..` paths and raw data URLs are refused.
- Client: choosing "Upload photo" in the theme sheet, or Save in Room Settings with a new background / icon picture, uploads to the server.
  The room page understands `/uploads/...` pictures everywhere a `data:` picture worked (background, hides the built-in decoration, settings preview, icon).
- Preset themes, cover photo, name and announcement were already server-side; they are unchanged.
No database migration needed (`rooms.theme` and `rooms.badge` are TEXT).

## Tests
- `tests/roomImages.test.js` (5 new), `tests/fruitWheel.test.js` (date-dependent clock fixed — it failed on any day after 2026-12-01).
- Room e2e: new check that a server wallpaper is applied and hides the decoration, and a preset brings it back. The stale "host name = Bob" check now
  expects an empty name while the owner is not on the top seat (your 2026-12-01 request).
- Still failing / flaky (not part of this change): VOICE LiveKit check with the fake LiveKit; "locked seat" is timing-flaky.

## Not verified here
Real PostgreSQL / Express / Socket.IO (no `npm install` possible in this sandbox), a real phone, real image upload through Express.
Test on Termux: set a background picture, leave the room, open it again.
