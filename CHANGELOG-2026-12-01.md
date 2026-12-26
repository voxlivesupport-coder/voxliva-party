# VoxLiva — Server-backed Fruit Wheel integration (2026-12-01)

- Integrated the uploaded `game_greedy_updated.html` into the existing Greedy Baby game iframe. Its layout, CSS, wheel artwork, fruit symbols, chip artwork, animations and sounds are retained.
- The client no longer decides outcomes or maintains a demo wallet. Authenticated bets use the real VoxLiva virtual-Diamond wallet and append-only wallet ledger.
- Added a separate `server/games/fruitWheel.js` engine with the supplied 8 fruits, multipliers, 8 chip sizes and 30-second betting window. The server chooses the winning fruit and credits payouts atomically.
- Added shared server-backed ranking (today/yesterday) and shared ledger records endpoints. LocalStorage demo records and generated bot rankings are removed from the replacement game HTML.
- Kept the existing Greedy Baby engine, its state keys, its API and its ledger kinds untouched. Fruit Wheel uses separate `fruitwheel:*` state keys and `fruitwheel_*` ledger kinds. No destructive database operation or migration is required.
- Tests added in `tests/fruitWheel.test.js`. PostgreSQL runtime and two-device live testing remain required before production launch. Run the game engine on one app instance only.
