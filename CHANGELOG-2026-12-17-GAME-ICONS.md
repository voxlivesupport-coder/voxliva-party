# 2026-12-17 — Room Game sheet icons

Changed the three circled tiles in the room's Game sheet:
- Teen Patti        -> public/assets/games/3patti.webp    (from 4415.png)
- Lucky777          -> public/assets/games/lucky777.webp  (from 4416.png)
- Greedy Food Wheel -> public/assets/games/fruitbear.webp (from 4419.png)

GreedyFarm, Party Game and Tools tiles are untouched. Tap ids (tp / sl / gb) and game logic are unchanged.
Images: transparent background, cropped and padded to a 360x360 square (~56-64 KB each).

Source: frontend/gameIconPatches.js (registered in scripts/build-frontend.js); public/index.html rebuilt with `npm run build:frontend`.
Not run: the full test suite and an on-device check (do this in Termux).
