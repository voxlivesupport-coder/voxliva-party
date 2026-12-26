# 2026-12-05e — Golden Fire Swirl frame alignment: real root cause fixed

## Root causes (all three were real; the earlier CSS-only fixes could never work)
1. **Screen px vs layout px.** The whole app is a fixed 1080x2400 canvas shrunk with `transform: scale(sx, sy)` (`fit()`).
   `vox-frame.js` measured avatars with `getBoundingClientRect()` (SCREEN px) and wrote them straight into `left/top/width/height`
   (LAYOUT px inside the scaled canvas). On a 360px phone (scale ~0.33) the frame was ~3x too small and shifted up-left away from
   the photo. `place()` now divides by the host's own scale factor (rect / offset size), uniform or non-uniform.
2. **Wrong artwork geometry.** The code assumed a 400px canvas with the ring at 75% (ratio 1.33) and the store used 140% / -20%.
   The real .svga is 413x413; its transparent opening is centred at (206.5, 198) and is ~0.41-0.45 of the canvas. The frame box is now
   `photo diameter x 2.22`, positioned so the opening centre = photo centre (cx 0.5, cy 0.479).
3. **Frame mounted inside the clipped photo wrapper.** An earlier patch moved the frame INSIDE `.sav` (overflow + border-radius circle).
   It is now a sibling of `.sav` (as in the original markup), so the photo stays round while the frame is never clipped.
   `hostOf()` also mounts auto overlays in the nearest non-clipping ancestor.

4. **(found from the owner-seat phone screenshot) SVGA art drawn at k x k instead of k.** We scale the player's native 413px stage with one
   CSS transform k = frameBox/413. The real player evidently sizes its canvas from the already-transformed stage, so the art was scaled a
   second time: owner-seat art was ~413*k^2 = 234px instead of the 311px box (frame small and pulled to the top-left of its box). The store
   preview has k ~ 1.02, so it looked fine there. `fitStage()` now MEASURES the painted canvas on screen (x axis only, because the page
   scale can be non-uniform) and corrects its own scale until the artwork box equals the frame box, whatever the player build does.
   It re-checks after the player starts (rAF, 80ms, 400ms, 1.2s) and on every resize/place.

## Changes
- `public/js/vox-frame.js`: measured geometry, scale-aware `place()`, layout-px size filters, non-clipping host, labels above frames.
- `frontend/frameStorePatches.js`: `frameWrap()` uses the same geometry (seats, owner seat, store detail preview).
- `frontend/roomPatches.js`: removed the 3 patches that put the frame inside `.sav` / made it overflow visible.
- `public/index.html` rebuilt from source + patches.
- Tests: `tests/frameSeatAlignment.test.js`, `tests/frameStorePreview.test.js`, `tests/e2e/frame-render.e2e.js` updated;
  new `tests/e2e/frame-seat-geometry.e2e.js` (real Chromium, 360px and 390px, screenshots in `tests/e2e/shots/`).

## Untouched
`server/`, `server.js`, `database/`, wallet, price (500,000), 15 days, purchase idempotency, ownership checks, equip/remove/renew, expiry, the .svga asset.

## 2026-12-06 update
- `VoxFrame.version = '2026-12-06b-self-correcting-fit'` so you can verify which code a phone is really running:
  `curl -s localhost:3000/js/vox-frame.js | grep -c 2026-12-06b` must print 1.
- `START-VOXLIVA-TERMUX.sh` is now ONE command: reuses an old .env if present, otherwise `scripts/termux-bootstrap.sh` installs/starts
  PostgreSQL, creates the `voxliva` database and a fresh .env (never overwrites an existing .env), stops a previous `node server.js`, starts the server.
