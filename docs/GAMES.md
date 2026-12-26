# Games & rewards — server-authoritative status

All randomness is drawn on the server with `crypto`; every diamond movement is one atomic ledger transaction (`server/games/gameService.js`, `server/services/walletService.js`).
Values below were read from `VoxLiva-Clean-Fixed.html` (embedded room).

| HTML feature | Server implementation | Status |
|---|---|---|
| Gift send (price x qty, "Everyone") | `gift:send` socket + `walletService.sendGift` — price x qty charged ONCE, split between receivers | done, unit-tested |
| Gift/level stats (`gifted`, `rcvd`) | `user_stats` table, updated in the gift transaction | done; level formula `ppLvCalc` still to port (P9) |
| Red Packet (20-120, daily) | `POST /api/games/red-packet`, once per **UTC** day (HTML used device-local day) | done, unit-tested |
| Level Up Racing (bet 10) | `POST /api/games/race` | done, unit-tested — **see warning** |
| Lucky Bag (60k/150k/210k x 10/20/30/50) | `luckybag:send` socket: server picks seated receivers + shares, refunds unused | done, unit-tested |
| Rocket (2,000,000 diamonds fills the bar -> one winner, 10k/20k/30k) | bar in `game_state`, reward queued in the gift transaction, paid once via ledger key; `rocket:launch` event | done, unit-tested |
| PK battle (5/10/15/20 min, teams by seat) | `pk:open/start/end/close` (owner/admin only), scored by gifts, server timer; state in `room:join` snapshot | done, unit-tested; state is in process memory |
| Frame store (5 frames) | `/api/store/frames`, buy (idempotent), equip | done, unit-tested |
| Gift banner (`gbShow`/`gbEnd`) | pure visual, driven by `gift:sent` events | nothing to build |
| Ludo | client game vs bots, **no stakes, no wallet** | keep client-side; real multiplayer NOT implemented |
| Teen Patti (A/B/C chairs, 20 s rounds, winner pays 2.9x) | needs a shared server round engine (cards, pots, bets, settle) | **Server engine DONE + unit-tested** (`server/games/teenPatti.js`, `GET /api/games/teenpatti`, `POST /api/games/teenpatti/bet`, socket `tp:subscribe` -> events `tp:round|tp:pots|tp:result`). The embedded game's client script still uses bots/`parent.S.coins` until the P9 JS bridge is applied. Round loop must run on ONE instance (`TEENPATTI_ENABLED=false` on others). |
| Greedy Food Wheel (`source/games/greedy_food_wheel.html`: Roast Chicken/Apple/Lemon/Strawberry/Mango/Fish/Burger/Pizza; multipliers 45x/5x/5x/5x/5x/10x/15x/25x; chips 1K–10M; 30 s betting) | `server/games/fruitWheel.js`; `GET /api/games/fruitwheel`, `POST .../bet`, `POST .../undo`, `POST .../leave`, `GET .../leaderboard`, `GET .../records`; `fruitwheel:*` game_state keys and `fruitwheel_*` wallet ledger kinds | server-authoritative engine + shared PostgreSQL ranking/history; replaces the old GreedyBaby launcher in the same popup. The UI translates its visual food order to the established server ledger order and uses no local demo balance, client winner draw, or local-only records. |
| Birthday reward (60,000 diamonds in mail) | HTML `CONVS` is empty (no data source) | not wired — needs a product decision |
| CP hearts (`cpGift`) | per-pair value from CP gifts | not done (P9) |

## Owner decisions required before launch
1. **Fruit Wheel is virtual-Diamonds-only.** It does not accept INR/cash, deposits or cash-outs. The 8 fruit multipliers have an expected return of about 97.2% under inverse-multiplier server draw weights. Chips match the supplied HTML (25K, 50K, 100K, 500K, 1M, 3M, 9M, 15M).
2. **Racing pays 210%.** The HTML table (>0.5: 20, >0.8: 50, >0.95: 150, bet 10) returns 2.1 diamonds per diamond bet on average — players can print diamonds. Implemented as-is to match the UI; change `racingPayouts` or lower `RACING_DAILY_CAP` (default 50/day/user) before real money is involved. `racingExpectedReturn()` in `gameService.js` computes the number.
3. **Gift bean reward** for receivers is seeded 1:1 with the diamond price (`003_gift_seed.sql`) — change if your economy differs.
4. **How users obtain diamonds**: the HTML has no recharge screen; only admin adjustment exists (`POST /api/admin/wallet/adjust`).
5. Red packet resets at UTC midnight (not device-local midnight).

The Fruit Wheel and other game round loops are designed for one active application instance. Set `TEENPATTI_ENABLED=false` on additional instances; the current flag disables all three game schedulers.

## Known limitations
- PK state and room presence live in process memory: run a single instance until moved to Redis.
- Everything here was verified with in-memory stores. The PostgreSQL SQL (`pgWalletStore.js`) and real Socket.IO transport are UNVERIFIED until run with Postgres (see PROJECT_STATUS.md).
