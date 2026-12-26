# 2026-12-05d — Frame Store top-page API and SVGA preview fix

## Root cause confirmed from the uploaded build
The Store screen (`storeOpen`) is authored in the top-level page, while `RT` is declared only inside the embedded room `srcdoc` closure. The Store Buy/Equip handlers were therefore checking a room-only bridge from the wrong JavaScript context and always showing the false "Connect to the server" toast. The earlier regression test checked the room bridge string elsewhere in the generated HTML, so it did not cover these top-page Store handlers.

## Changes
- Store inventory now loads through `VoxApi.ensureToken()` and `VoxRoom.frames()` from the top-level page.
- Buy now calls the authenticated REST-backed `VoxRoom.buyFrame(frameId)`, then reloads server-owned inventory and wallet balance.
- Equip/remove now calls `VoxRoom.equipFrame(frameId)` and reloads server-owned inventory.
- API failures show the actual server/session/funds error instead of a false connection message.
- Store and detail previews explicitly use the shared `VoxFrame.mount()` SVGA renderer with transparent backgrounds.
- Added regression tests for the actual top-page Store handlers and explicit SVGA mounting.

## Validation
- Frontend rebuilt successfully.
- JavaScript syntax check passed.
- `node --test tests/*.test.js`: 301 passed, 0 failed.
- Real Termux/PostgreSQL purchase and Android SVGA playback still require on-device verification.
