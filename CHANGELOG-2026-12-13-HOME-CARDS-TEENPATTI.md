# 2026-12-13 — Home cards artwork + Teen Patti bet fix

## 1. Home: Ranking / Family / CP-Friend cards
- New artwork: public/assets/home/home-ranking.webp, home-family.webp, home-cp.webp (resized from the supplied PNGs, ~80 KB each).
- Animation (CSS only): staggered pop-in, gentle float, shine sweep, twinkling sparkles, colour glow, press-down feedback; disabled for prefers-reduced-motion.
- Tap behaviour unchanged: Ranking -> rank page, CP/Friend -> cp page, Family -> "Family" toast (there is no Family page yet).
- Source: frontend/homeTilesPatches.js (registered in scripts/build-frontend.js).

## 2. Teen Patti: heavy betting stopped working
- Cause: every chip tap = 1 request, and Teen Patti/Greedy Baby bets shared ONE limiter with red-packet/race/frames: 10 requests per 10 s per user.
  The 11th tap got HTTP 429 and the game rolled the bet back.
- Fix (server/routes/games.js): separate `betLim` (60 per 10 s per user) for /api/games/teenpatti/bet and /api/games/greedybaby/bet. Other routes keep 10 per 10 s.

## 3. Build-pipeline safety
- The Google/Firebase sign-in client code existed only in public/index.html; scripts/termux-start.sh runs `npm run build:frontend`, which regenerates that file and would have deleted it.
  It is now kept as frontend/googleSignInPatches.js. Verified: a fresh build is byte-identical to the shipped public/index.html.

## 4. Home banner
- The "Gift & Get!" emoji banner (with its dots) is removed; the Voxliva 2027 banner image (public/assets/home/home-banner.webp) is shown instead, with a soft zoom, shine sweep and glow.
- Source: frontend/homeBannerPatches.js. A fresh build is byte-identical to the shipped public/index.html.
