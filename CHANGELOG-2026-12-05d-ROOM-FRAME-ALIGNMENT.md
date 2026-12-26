# 2026-12-05d — Golden Fire Swirl Room Seat Alignment

## Issue
The equipped Golden Fire Swirl frame was rendered as a separately positioned sibling of the seat photo. On the embedded room layout this could drift away from the photo, so the animation appeared above/left of the avatar.

## Fix
- Moved the animated frame mount inside the exact `.sav` avatar wrapper for regular seats and the owner top seat.
- Made the avatar wrapper allow the transparent frame art to extend outside its circular photo while keeping the photo itself circular.
- Centered and scaled the frame mount relative to the avatar wrapper (`left/top: -20%`, `width/height: 140%`) so both scale and position follow the photo together.
- Kept the real SVGA animation, transparent asset, server-side ownership, purchase, equip, remove, renew, and expiry behavior unchanged.

## Validation
- Frontend rebuilt from the canonical source using `npm run build:frontend`.
- `node scripts/check-syntax.js`: passed.
- Focused frame tests: 8 passed, 0 failed (seat alignment, owner seat, frame asset, Store preview and purchase bridge regression checks).
- Full test suite not run in this build environment because dependency installation did not complete; run `npm install` then `npm test` on the deployment environment if a full-suite run is required.
