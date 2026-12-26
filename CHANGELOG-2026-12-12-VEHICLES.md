# 2026-12-12 — Vehicles (entry effects), SVGA uploads, room-list fix

## Run once
`npm run migrate` (adds 019_vehicles.sql), then restart. Rebuilt `public/index.html` is included.

## 1. Room disappears when its owner leaves — fixed
`GET /api/rooms` only returned rooms with someone inside (plus the caller's own). Now every OPEN room is listed until the owner/admin closes it;
one room per owner; rooms with people first. (server/routes/rooms.js)

## 2. Vehicles
- Store: new **Vehicles** tab (account Store, and the Store opened inside a room hands over to it). Preview, Buy, Use on my ID / Remove; owned ones also under My Items.
- Price floor 500,000 Diamonds (DB CHECK + service). Price/days are read on the server at purchase time. Buying again while active extends it.
- Entry effect: when an owner of an equipped, unexpired vehicle really enters a room (not a reconnect, not "hide online status"), the server sends `vehicle:entry`
  and every phone in the room plays the SVGA full screen with its sound (public/js/vox-vehicle.js). Queue of max 3, 25 s hard stop, taps pass through.
- Six bundled vehicles seeded (500,000 / 30 days): Lime Supercar, Royal Horse, Neon City Helicopter, Space Fighter, Romantic Magic, National Day Flag.

## 3. Admin panel
- New **Vehicle Management**: upload .svga (16 MB, <= 20 s), name, price (>= 500,000), days, activate/deactivate, edit, delete, send to / revoke from a user ID, history.
- **Frame Management** now also accepts animated **.svga** frames (stored in the database, served at /assets/svga/<name>).

## 4. The supplied SVGA files were "alpha-packed"
Five of six stored colour + a grey mask side by side in one JPEG; a normal player shows the raw sheet. `scripts/unpack-svga.py` rebuilds real transparent frames
(WebP + alpha, sound untouched). Layouts: `vap-right` (--mask-dy N if the mask panel is shifted), `alpha-left`, `none`. Needs Python + Pillow + numpy.
**New uploads must already have a transparent background** — run packed files through this script first.

## Verified here / NOT verified
- `npm test`: 383/383 (8 new in tests/vehicles.test.js), syntax check, UI check, frontend rebuild.
- NOT run: PostgreSQL (migration + stores), real server, browser playback, SVGA sound on a phone. Please test: migrate, upload in admin, buy, equip, enter a room with 2 phones.

## Update — real pictures in the Vehicle Store
Cards and the detail sheet show the vehicle's own picture instead of a 🚗 icon. Bundled vehicles ship `<name>.poster.webp` (scripts/make-vehicle-posters.py);
uploaded ones get their picture cut out of the SVGA at `/assets/svga/<name>.poster` (no image library needed). "Preview" still plays the full animation + sound.

## Update 2 — entry effect reliability, compact stores
- The joiner now gets the effect inside the `room:join` answer (`entryEffect`); the others get `vehicle:entry` (socket.to, joiner excluded). No more timing race.
- If an effect cannot play, a small banner says why ("player library missing", "file could not be loaded", ...) and the server logs `[vehicle] entry effect lookup failed`.
- Frame Store + Vehicle Store: 3 columns, about half the card size, smaller text/buttons, bottom padding so the tab bar never covers the last row.

## Update 3 — games
- Fruit Wheel: Mango (5x) and Fish (10x) swapped places on the wheel; the server list and the game screen are swapped together so a bet always lands on the fruit you tapped.
  A round that was running during the upgrade may show its history icons swapped once.
- Instant bets in Greedy Baby, Fruit Wheel and Teen Patti: the tap (chip, pot, balance) shows at once; server calls run in the background in tap order, each with its own
  idempotency key, and are undone with a message if the server refuses. Before, every tap waited for the server + a wallet refresh and taps in between were ignored.

## Update 4 — seat icons on picture rooms, Teen Patti chips
- Seat icons (mic / lock) lost their gold on rooms with a picture wallpaper: the gold gradient is defined inside the decoration layer, which was switched to display:none.
  It is now only made invisible (visibility:hidden), so the gradient keeps working. Seats themselves were never moved.
- Teen Patti: new chips 5M and 25M after 1M (server accepts them; the chip row scrolls sideways). Chip pictures: source/games/tp-chip-5m.png, tp-chip-25m.png.
