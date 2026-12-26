# Fruit Wheel integration report — 2026-12-01

## What changed

- The supplied `game_greedy_updated.html` is now the game opened by VoxLiva's existing Greedy Baby launcher. Its wheel artwork, fruit artwork, chip artwork, styling, sounds and layout are retained.
- The readable source is `source/games/game_greedy_updated.html`; `npm run build:frontend` embeds it into the existing iframe blob.
- The old client-side demo click/settlement path, `Math.random()` winner selection, generated ranking names, and localStorage record/ranking implementation are disabled/removed from the replacement game.
- New server engine: `server/games/fruitWheel.js`.
- New authenticated API routes:
  - `GET /api/games/fruitwheel`
  - `POST /api/games/fruitwheel/bet`
  - `POST /api/games/fruitwheel/leave`
  - `GET /api/games/fruitwheel/leaderboard?period=today|yesterday`
  - `GET /api/games/fruitwheel/records?scope=mine|others`
- Realtime round/result events use the authenticated Socket.IO `fruitwheel` channel.

## Game rules copied from the supplied HTML

- Fruits in order: Apple, Fish, Strawberry, Lemon, Mango, Burger, Pizza, Chicken.
- Multipliers: 5x, 10x, 5x, 5x, 5x, 15x, 25x, 45x.
- Chips: 25,000; 50,000; 100,000; 500,000; 1,000,000; 3,000,000; 9,000,000; 15,000,000 Diamonds.
- Betting period: 30 seconds.
- Result/next-round hold: 12 seconds.
- Server winner selection uses inverse-multiplier weights (about 97.2% expected return).
- The currency is VoxLiva in-app virtual Diamonds only. There is no INR/cash betting, deposit or cash-out flow.

## Existing data protection

- The existing `server/games/greedyBaby.js`, `/api/games/greedybaby` routes, old `gb:*` game_state keys and `greedybaby_*` ledger kinds are preserved.
- Fruit Wheel uses separate `fruitwheel:*` `game_state` keys and `fruitwheel_*` ledger kinds.
- Bets, refunds and wins use the existing wallet service and append-only `wallet_ledger` inside PostgreSQL transactions.
- No SQL migration is required. No existing table is dropped, truncated, reset or recreated.

## Validation

- `npm test`: 272 passed, 0 failed.
- `npm run check`: Syntax OK.
- `npm run verify:ui`: markup identical; CSS/markup preserved.
- The four scripts in the embedded Fruit Wheel HTML pass JavaScript syntax parsing.
- Browser E2E was not run: Playwright is missing in this build environment (`Cannot find module /opt/npm-tools/node_modules/playwright`).
- Real PostgreSQL integration and two-device phone/browser testing were not run in this environment. The project README already marks PostgreSQL/runtime production verification as pending.

## Deployment cautions

- Run the round schedulers on one active application instance only. The existing `TEENPATTI_ENABLED=false` setting disables the game schedulers on additional instances.
- Before production, install dependencies, run the existing PostgreSQL integration test against a dedicated test database, then test two signed-in phones against the same live server. No production database migration is needed for this integration.
