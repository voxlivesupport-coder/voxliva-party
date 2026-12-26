# Greedy Food Wheel replacement report

## Replacement completed in source

- The uploaded `greedy-food-wheel (2).html` is now the canonical game source at `source/games/greedy_food_wheel.html`.
- The existing home-game tile now reads **Greedy Food Wheel** and opens this HTML in the same `openGB` popup/iframe slot. The host popup dimensions and the HTML's 425x722 responsive stage-fit behavior are retained.
- The old GreedyBaby UI blob (`GB_B64`), old HTML source, old server engine, old API routes, old socket room handlers, and old unit test file have been removed.
- Migration `024_retire_greedybaby.sql` removes the retired `gb:round`, `gb:history`, and `gb:meta` state. If an old round was still betting/settling, its outstanding bets are refunded to the affected Diamond wallets first. Historical ledger rows are preserved.

## Live game behavior

- The browser no longer chooses a winner, credits winnings, or stores game records in localStorage.
- Bets, balance, round phase, timer, winner, payouts, result history, top-three winners, and leaderboard are read from the VoxLiva server.
- Bet requests use idempotency keys and the existing atomic Diamond wallet transaction.
- `UNDO` now refunds the latest server-recorded bet. `CLEAR` refunds all open bets in the current betting phase.
- The supplied HTML's visible food order is translated to the established server food index order, so old active Fruit Wheel state and ledger semantics remain consistent.
- The nine chip values are 1K, 5K, 10K, 50K, 100K, 500K, 1M, 5M, and 10M Diamonds.
- The old fabricated jackpot counter was hidden because the project has no server-side jackpot pool or payout rules. The daily/yesterday ranking itself now loads from the server leaderboard.
- The demo top-up button and demo result trigger are hidden.

## Checks

- `npm run check` — passed.
- `npm run build:frontend` — passed.
- `npm run verify:ui` — passed; approved home/room markup and CSS baseline retained.
- `npm test` — 441 tests passed.
- Browser Playwright E2E was not executed in this build environment because the Playwright package/browser is not installed. The E2E test source has been updated for the new game.

## Deployment notes

- The actual PostgreSQL migration has not been run against the user's live database in this environment. It will run through the project's normal startup migration process unless `AUTO_MIGRATE=false`.
- The provided HTML's Tailwind CDN script is retained to preserve its utility-class styling; the game therefore expects network access for that CDN at runtime.
- The game is configured for in-app virtual Diamonds only. Keep cash deposits, cash betting, and cash withdrawals disabled unless the operator has separately completed applicable legal and platform reviews.


## Mobile popup visibility hotfix — 2026-12-16

- Root cause found in the supplied game HTML: it used Tailwind utility classes (including `hidden`, `absolute`, `inset-0`, and flex layout utilities) but did not actually load the Tailwind CDN stylesheet/runtime. As a result, modal elements marked `hidden` could render visibly on first load, including the `No Bet` result and `Daily Game Ranking` overlays, while the intended game view appeared obscured/misaligned.
- Added the Tailwind CDN script before the Tailwind configuration block, and added a local CSS fallback for `.hidden` plus explicit positioning/display behavior for the result and ranking modals. This prevents the two overlays from appearing on initial load even if the CDN is unavailable; when opened, they receive the expected full-screen modal positioning.
- Rebuilt `public/index.html` from the canonical source.
- Re-validation: `node scripts/check-syntax.js` passed; `node scripts/build-frontend.js` passed; `node scripts/verify-ui.js` passed against the approved UI baseline; `npm test` passed (441/441).
- Browser/device visual E2E was not run in this environment. The CDN still enhances the supplied HTML's broader Tailwind utility styling; the local fallback specifically protects hidden-state and modal positioning.
