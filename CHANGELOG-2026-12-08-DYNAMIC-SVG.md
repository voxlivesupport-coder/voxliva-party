# 2026-12-08 — Dynamic SVG Frame & Gift Management
Base: VoxLiva-UI-Fixes-2026-12-07-v4.zip (already had migration 016, svgSanitizer, assetService, pgAssetStore — not wired).
## Server
- NEW `server/routes/svgAssets.js` (admin upload/update/activate/delete/assign/revoke/history, notifications, `/assets/svg/:name`), mounted in `server/app.js`.
- `gameService`: buy/equip/active/catalog read price, duration, art from `frames_catalog`; permanent frames can't be re-bought; `frameCatalog()`, `frameArt()` added. Memory-store fallback keeps the old built-in frame for unit tests.
- `pgWalletStore`: `getFrameDef`, `listFrameCatalog`; gift list/info include `media_kind`, `svg_url`.
- `pgProfileStore`/`profileService`: profile frame + purchase history carry name/asset/fit from the catalog.
- `routes/wallet.js`, `sockets/hub.js`: SVG gifts (`sg_…`) listed in the Gift Box and broadcast with an `svg` payload on `gift:sent`. `routes/customGifts.js` now only touches `media_kind='video'` rows.
## Client
- `vox-frame.js`: `register()` for catalog frames, `kind:'svg'` rendered as an `<img>` in the same scaled stage as SVGA. `vox-store.js`, `vox-follow.js`: dynamic catalog / Permanent label / owned-but-archived art.
- `frontend/dynamicFramePatches.js` (+ build script): in-room Store, My Items, detail preview, timers and profile history are no longer hard-coded to one frame. `room-bridge.inc.js`: SVG gift in Gift Box + animation overlay.
- `vox-notify.js`: shows admin-assignment notices.
- `admin.html`: Frame Management page and SVG Gifts section (mobile responsive).
## Tests
- NEW `tests/svgAssets.test.js`, `tests/svgAssetRoutes.test.js`, helper `memoryAssetStore.js`; 3 old tests updated (they asserted the hard-coded frame text). Unit suite: 358/358.
- NEW `tests/integration/svg-assets.integration.js` (real PostgreSQL; run on Termux).
## Not changed on purpose
- SVG upload now accepts editor-style SVGs with a plain DOCTYPE (ENTITY/internal-subset still rejected); picker unfiltered; limit 2 MB.
- Where frames are drawn (voice-room seats/host seat, as before). No new migration needed beyond the existing 016.
