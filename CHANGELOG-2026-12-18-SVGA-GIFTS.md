# 2026-12-18 — Two SVGA gifts in the Gift Box (Customized tab)
- **Eagle** (`audio_synced_sample.svga`) — 1,000,000 Diamonds. **Star** (`star.svga`) — 200,000 Diamonds. Receiver beans = price (same 1:1 rule as the built-in gifts).
- Files: `public/assets/gifts/{eagle,star}.svga` + preview pictures `{eagle,star}.png` (cut out of the SVGA art).
- `database/migrations/026_svga_gifts.sql`: `gifts_catalog.media_kind` now also accepts `'svga'`; seeds the two gifts (safe to run twice).
- Server: `gift:sent` carries an `svga` payload; `GET /api/gifts` returns `mediaKind: 'svga'`, `svgaUrl`, `thumbnailUrl`. Charging/idempotency/balance rules are the existing gift rules (unchanged).
- Client (`frontend/room-bridge.inc.js`): both gifts show in the Customized tab; when sent, every device in the room plays the SVGA full screen once (queued like the other custom gifts) using the SVGA player (`/js/svga.min.js`, jsDelivr fallback).
- Admin Panel: these two are seeded by migration; they are not in the admin "SVG gifts" list (that list only manages uploaded SVG gifts).
- Run `npm run migrate` once.
