# 2026-12-17 — Greedy Food Wheel: Fruit/Pizza mix buttons, mix results, new Pizza icon, live bettors

## Buttons
- Left "Fruit" button: one tap = one chip (the selected chip) on each of Apple, Lemon, Strawberry, Mango (4 chips, balance must cover 4x).
- Right "Pizza" button: one tap = one chip on each of Fish, Burger, Pizza, Chicken. Icon replaced with the supplied pizza photo.
- The old highlight-filter behaviour of those two buttons is gone. The x25 Pizza tile is untouched.
- Undo takes back the whole Fruit/Pizza tap at once (the 4 chips share one group id on the server).

## Mix rounds (server logic existed; the client could not show it - fixed)
- Fruit Mix / Pizza Mix come up rarely (server odds unchanged). When it lands, ALL four items of the group win: payout = sum of (chips x multiplier) of the four items.
- Client: pointer spins, the four tiles light up, popup/summary say "Fruit Mix Winning" / "Pizza Mix Winning" with the total, history + records show a 4-item mix icon.

## Live table (who bet where)
- Server announces every accepted chip (`fruitwheel:bets`: bettor public id, name, photo, food, amount). No internal numeric ids.
- Client: other players' chips drop on the tile and a small avatar (photo or initial) of each bettor sits on that tile (max 4 per tile). Cleared every round. Old-round and own chips are ignored.

## Files
server/games/fruitWheel.js, source/games/greedy_food_wheel.html (rebuilt into public/index.html), tests/fruitWheel.test.js.

## Verified
Full suite 455/455. Headless-browser checks: 4+4 grouped chips from the buttons, avatars on the right tiles (old round ignored), Pizza Mix result (4 tiles lit, title + history icon), no page errors.
## Not verified (needs 2+ real phones)
Real multi-user flow, and that this app's own player id equals the id the server announces (if not, your own chips may also show as a small avatar - cosmetic only).
Bettor name + photo are now visible to everyone watching the game (same data the winners' top-3 already shows).
