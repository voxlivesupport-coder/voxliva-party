# UI Fixes — 2026-12-07

## Changes
- Locked the Following view to the viewport and disabled page scrolling on that view.
- Anchored the Room/User search header at the top of the viewport; search results remain independently scrollable.
- Fixed Lucky777 source CSS being appended after `</html>`, which caused CSS comments/rules to render as visible text over the game.
- Moved the existing Lucky777 style overrides into the document head and added short-screen responsive sizing so the reels, status fields, and controls fit more reliably.

## Verification
- `node scripts/build-frontend.js` — passed (148 frontend/game patches).
- `node scripts/check-syntax.js` — passed.
- `node --test tests/roomFollow.test.js tests/slot777.test.js` — passed (12 tests).

## Notes
- No database migrations or Neon credentials were changed.

## 2026-12-07 follow-up: Following back navigation and Me menu wiring
- Following now remembers the screen it was opened from (Me or Profile), intercepts the in-app back arrow, and handles Android/browser `popstate` back navigation so it returns to VoxLiva instead of leaving the page.
- Added `public/js/vox-me-menu.js` and included it in the frontend build. SVIP opens the existing SVIP screen; Family opens the existing profile family section; My Items opens the profile inventory section.
- Store and Gold Mine now provide honest in-app notices: the frame shop is currently room-only, and Gold Mine has no user-facing implementation in this repository. No fake pages or fake purchase actions were added.
- No database migrations or `.env` values changed.
