# 2026-12-05c — Golden Fire Swirl visible on every avatar (server-driven)

Kept unchanged: the window.RT -> room-local RT fix, Buy/Equip bridge, error handling, regression test, PostgreSQL purchase transaction,
idempotency, 15-day expiry and the 10-second server cleanup.

## New
- GET /api/store/frames/active (auth required): every user whose equipped frame is still valid on the SERVER clock (PostgreSQL now()).
  Replaced wholesale by the client on every poll, so expired/unequipped frames vanish. No localStorage, no viewer inventory.
- public/js/vox-frame.js: draws the real SVGA (/assets/golden_fire_swirl_frame.svga, 413x413, 15 fps, 45 frames) around any avatar whose
  photo URL matches the server list (img or background-image) or that has data-vx-frame. Overlay is a pointer-events:none sibling at
  1.333x the avatar (transparent centre keeps the photo visible), centered, above the photo, ResizeObserver-tracked. One shared parsed
  movie, one player per avatar, max 24 at once, players stopped/cleared when avatars leave the DOM or the frame is removed.
  Works in the page AND the room iframe (the iframe reuses the parent's data). Polls every 15 s and right after buy/equip.
- Shop preview: was a <canvas> handed to the parent's SVGA player (wrong document, invalid container) -> now a div mounted by VoxFrame.
- Profile page: no more per-open player leak; it only sets data-vx-frame from the server profile (Events list unchanged, no countdown).
- scripts/vendor-svga.js (postinstall) copies the SVGA player to public/js/svga.min.js (CDN stays as fallback).
- scripts/termux-start.sh: install -> migrate -> build -> tests -> start.
- Tests: tests/frameDisplay.test.js (6), tests/e2e/frame-render.e2e.js (12 browser checks, SVGA playback stubbed).

## Known limits
- Avatars are matched by photo URL, so users WITHOUT a profile photo (default avatar) get no frame outside their own profile page.
- Shop button labels are still the original "Use on my ID" / "Remove from ID" / "Renew" (same behaviour as Equip/Unequip).
