# VoxLiva UI Fixes — 2026-12-07 v4

## Updated
- Fixed the Following back arrow so it returns directly to the screen that opened Following instead of calling browser history back from the in-app arrow.
- Added a `popstate` handler for Android/browser Back while Following is open; it returns to the previous VoxLiva screen and keeps the app page active.
- Replaced the My Items frame placeholder icon with the real animated Golden Fire Swirl SVGA preview, while retaining server-confirmed ownership and expiry.
- Added an account-level Frame Store that can be opened from the Me menu without first entering a voice room.
- The new Frame Store uses the existing authenticated `/api/store/frames` endpoints for catalog, purchases, renewals, and equip/remove actions. Wallet balance is refreshed from the server after successful changes.
- Wired the Me menu entries: SVIP, Medal, Level, CP/Friend, Family, Store, and My Items to their existing screens/features. Wallet keeps its existing route.

## Honest feature boundaries
- Family opens the existing Family section on the profile. Family creation/joining is not implemented in this repository.
- Gold Mine remains unavailable because there is no implemented Gold Mine feature/API in this repository; it now shows a clear notice rather than pretending to open a feature.

## Verification
- `node scripts/build-frontend.js` — passed (148 frontend/game patches).
- `node scripts/check-syntax.js` — passed.
- `node --check` for `vox-follow.js`, `vox-me-menu.js`, and `vox-store.js` — passed.
- `npm test` — passed, 327 tests.
- `npm run verify:ui` — passed; original markup/CSS unchanged, only script blocks differ.
