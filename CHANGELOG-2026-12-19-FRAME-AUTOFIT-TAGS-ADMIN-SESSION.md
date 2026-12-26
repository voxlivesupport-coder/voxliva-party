# 2026-12-19 — Frame auto-fit, compact profile tags, admin panel session guard

## 1. Seller / Admin frames left an empty gap around the photo (and any new frame had to be tuned by hand)
- ROOT CAUSE: `seller_treasure` and `super_admin_gorilla` were seeded (migration 017) with a PLACEHOLDER geometry (size 2.22, centre 0.5/0.5) copied from Golden Fire Swirl. Their photo openings are smaller and sit higher, so the photo was drawn too small and too low and a ring of empty frame showed around it. The other frames looked right only because their geometry had been tuned by eye.
- FIX 1 (existing frames): migration `910_frame_fit_seller_gorilla.sql` sets the MEASURED geometry (Seller Treasure 1.685 / 0.500 / 0.457, Super Admin Gorilla 1.807 / 0.500 / 0.452). It only touches rows still at the untouched placeholder, so a hand-tuned value is never overwritten. Run `npm run migrate`.
- FIX 2 (every future frame): new `server/assets/svgaFrameFit.js` measures the transparent photo opening from the .svga itself (decodes the movie, composites the alpha of 9 frames, finds the opening around the middle of the canvas, median over frames). Used by BOTH SVGA frame upload paths (`vehicleService.uploadFrameSvga` = the one the admin panel calls, and `assetService.uploadFrameSvga`). Size / Centre X / Centre Y left EMPTY in the upload form are now measured; a value typed by the admin still wins; if a movie cannot be measured (WebP/JPEG images, no clear opening) the old default is used as before.
- Calibration: on the three hand-tuned frames the measurement lands within 0.08 (Golden Ring 1.30 vs 1.32), 0.06 (Emerald Ring 1.51 vs 1.45) and 0.17 (Golden Fire Swirl 2.06 vs 2.22) of the tuned size, centre within 0.03. It deliberately errs towards a slightly LARGER photo, which the frame art covers, so no gap shows.
- NOT covered: plain .svg frames (static vector art) still use the manual size/centre fields or the 1.35 default; the measurement needs the SVGA bitmaps.

## 2. Profile tags (Admin / Seller) are compact
- `public/js/vox-tags.js`: the number given to a tag row is now a REFERENCE height (level badge + ~10 %). A tag is never taller than it and never wider than 3x it, aspect kept (no stretching). Admin tag: 99 x 22 (was 155 x 34, i.e. 1.8x the level width); Seller: 66 x 33. Gap between tags 8 -> 6.
- `frontend/tagPatches.js`: own profile and other-user profile 34 -> 33; room profile card 84 -> 92 (the admin tag there was 383 px wide, now 276).

## 3. Control panel login / logout ran things by itself
- Found in `public/admin.html`: (a) the router and every module page could run BEFORE login (page registration re-routes when the URL hash matches), so module code fired without a verified session; (b) logout reloaded the page but kept the `#module` in the URL, so the next login re-opened that module and its load functions ran straight away.
- FIX: the router is inert until `/api/admin/me` has confirmed an admin session (`window.__voxAdminReady`); logout switches it off first, ends the server session, clears the token and the URL hash, then reloads to the login gate; a fresh login always starts on the dashboard.
- Server side checked: `POST /api/auth/logout` revokes only the session that called it (no other device is logged out).
- NOT identified: which exact "automatic functions" the owner saw. The two causes above are the only paths found in the code that run module functions without a click; if something still fires on its own, send the module name.

## Tests (real run)
- `npm run check` OK; `npm run build:frontend` 224 patches applied exactly once; `npm run verify:ui` matches the approved baseline.
- `npm test`: 607/607 (10 new in `tests/frameAutoFit.test.js`: synthetic rings, median robustness, hand-tuned frame calibration, both new frames, migration values, upload paths, compact tags, admin session guard).
- UNVERIFIED (no browser/phone/PostgreSQL here): the look on a real device, `npm run migrate` against real PostgreSQL, a real admin-panel login/logout in a browser. Visual check done offline: both frames composited over a stand-in photo with old vs new geometry (new fills the opening).
