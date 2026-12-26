# 2026-12-14 — Vehicle entry effect centering and safe Termux launcher

## Vehicle purchase and effect display
- A successful vehicle purchase now equips that vehicle immediately inside the same atomic wallet/ownership transaction. This prevents the common 'bought but not equipped' reason for no room-entry effect; a later purchase selects the newly bought vehicle.
- Updated the Vehicle Store instructions and purchase confirmation to say that the vehicle is automatically equipped.
- Reworked `public/js/vox-vehicle.js` so the effect is mounted as a viewport-level overlay with a high stacking order and no pointer interception.
- The animation keeps its original aspect ratio and is scaled to fit the visible screen, centred both horizontally and vertically.
- Re-applies layout after the SVGA player creates its canvas and when the viewport/orientation changes.
- Keeps the five-and-a-half-second playback cap, queue, and independent embedded-audio playback.
- Invalid asset URLs and player/load failures now produce a visible diagnostic toast and console warning rather than silently doing nothing.
- Corrected the admin-upload test fixture to use the current seeded `lime_city_supercar.svga` asset (the stale `lime_supercar.svga` filename no longer exists), and aligned the expected upload width with the current 564 px source asset.

## Firebase and startup
- Added `START-VOXLIVA-TERMUX.sh`.
- The launcher preserves `.env`, checks that the Firebase service-account JSON matches `voxlive-204c3`, verifies Firebase Auth API connectivity, checks PostgreSQL readiness, runs syntax checks and migrations, then starts the server.
- It never initializes, resets, drops, or deletes PostgreSQL data. It does not print Firebase secrets or database credentials.
- The launcher uses the existing `.env`; do not put service-account JSON or `.env` in a public ZIP.

## Verification scope
- Source syntax and automated tests are run as part of the patch build.
- Real Android browser playback, mobile audio autoplay, and room-to-room live event playback still require an on-device test.
