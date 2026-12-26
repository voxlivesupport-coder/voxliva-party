# 2026-12-07 — Lucky777 server game + real follow lists / profile rows
- Lucky777 (Classic Slot 5 Lines): server-authoritative spins (`server/games/slot777.js`, `/api/games/slot777*`), ledger kinds slot777_bet/slot777_win, migration 015 (index only). Game file: `source/games/game_slot777.html`, opened from the room game grid.
- Me/Profile: Followers + Following counts are real; tapping either opens a two-tab list (Following / Followers with follow-back) from the server (`public/js/vox-follow.js`).
- Profile Frame / Medal / Gift rows come from the server (owned frames, worn medals, received gift history).
- Not verified: real PostgreSQL, two real phones. Built-in gift icons show 🎁 in the profile Gift row (custom gifts show their thumbnail).
- Tests: 327 unit pass; browser checks against mock/in-memory servers.
