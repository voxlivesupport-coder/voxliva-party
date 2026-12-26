# 2026-12-05c — Golden Fire Swirl transparent Store preview

## Root cause
The Store card used a standalone `<canvas>` and a second SVGA loader that only watched for `parent.SVGA`. The embedded Store runs in a room `srcdoc` iframe, where that global is not guaranteed to exist. The card therefore stayed as an empty beige square even though the SVGA asset and the shared frame renderer were present.

## Fix
- Replaced the Store's detached canvas loader with the same `data-vx-mount="golden_fire_swirl"` mount used by the frame preview/equipped-frame renderer.
- Removed the opaque beige tile background; the SVGA art's transparent pixels now reveal the page background.
- Kept the existing purchase, ownership, equip/remove, and 15-day expiry logic unchanged.
- Added a regression test to prevent the Store card from reverting to the detached canvas.

## Validation
- Frontend rebuilt successfully.
- JavaScript syntax check passed.
- `node --test tests/*.test.js`: 300 tests passed.
- Real Termux/PostgreSQL purchase and actual Android SVGA playback still need verification on the user's device; this build has not been connected to their live database.
