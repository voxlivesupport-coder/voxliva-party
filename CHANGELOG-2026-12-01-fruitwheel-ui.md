# VoxLiva Fruit Wheel — fullscreen layout, Diamond-only wording, Top 3 winners popup (2026-12-01)

## 1. Empty blue band removed (source/games/game_greedy_updated.html)
Cause: older "nudge" rules pushed the diamond bar (`translateY(16.5vh)`), the four utility buttons (`top:18vh`), the divider (`21vh`) and
the trophy/record buttons (`21vh+43px`) down, and shifted the lower panels up by 20px. That left ~100px of empty blue above the game and
made the wheel overlap TOTAL WINNING. A final style block (last in the file, so it wins) now lays everything out in normal flow:
controls row at the very top, wheel sized from the free height (container query units), TOTAL WINNING / chips / recent results below,
nothing overlapping. The room still opens the game in the same 360x530 frame (scaled x3), so every Android size gets the same layout.
The wheel, chips, countdown, recent results and all game rules are unchanged.

## 2. Diamonds only
No coin wallet or coin icon exists in the game; the remaining "virtual points" wording (ticker + aria label) now says Diamonds.
All bets, wins and the balance already use the existing Diamond wallet and append-only ledger (no new wallet, no new currency).

## 3. Top 3 winners popup
- Server (server/games/fruitWheel.js): at settlement the winners are ranked by payout (ties: lower user id), the top 3 get their real
  display name and profile photo from the `users` table (new read-only `fruitWheelUserCards`), and are stored in the round state.
  `GET /api/games/fruitwheel` returns `top3` (rank, publicId, name, photoUrl, payout, isMe — no internal ids) and `winnerCount`
  in the result phase. No database change / migration. The socket event payload is unchanged.
- Client: after the wheel stops, a red + gold popup shows Top 1 / 2 / 3 with gold / silver / bronze trophies, the real photo (letter
  avatar only if the photo is missing or fails to load), the real username, the winning item (taken from the round result, never
  hard-coded) and the Diamond payout. Fewer than 3 winners: only those. No winners: "No winners this round". Closes by itself
  (max 8 s), with the x button, or when the next round starts.

## Tests
- `npm test` 283 passed (2 new engine tests: ranking/privacy, and the no-winner / fewer-than-3 cases).
- Browser e2e (mock API): `tests/e2e/fruitwheel-ui.e2e.js` 26/26 (layout at 360x530, 320x480, 412x640; popup with 3 / 1 / 0 winners,
  broken photo, long name); room e2e now 44/45 — the five stale Greedy Baby checks were rewritten for the Fruit Wheel inside the real
  room page (server mode, Diamond bet charged by server, refused bet, popup, cancel/refund).
- Still failing (not part of this change): the VOICE LiveKit check in room e2e (fake LiveKit). "locked seat" is timing-flaky.
- `npm run doctor` also checks the winners-popup user lookup on your real database.

## Not verified here
Real PostgreSQL / Express / Socket.IO, real phone, real multi-user rounds. Test on your Termux with two accounts.
