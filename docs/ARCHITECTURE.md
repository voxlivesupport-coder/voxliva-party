# Architecture

```
Browser (public/index.html = original HTML + JS-only patches)
  ├─ js/vox-api.js    REST client (Bearer access token, refresh on 401)
  ├─ js/vox-room.js   ONE Socket.IO connection; the embedded room iframe attaches an adapter
  └─ js/vox-voice.js  LiveKit client (audio). Token comes from POST /api/rooms/:id/voice
Server (server.js -> server/app.js)
  ├─ routes/*      REST (auth, users, rooms, messages, wallet, games, voice)
  ├─ sockets/hub   rooms, seats, chat, gifts, lucky bag, PK, rocket (authenticated, per-event authorization)
  ├─ services/*    walletService (atomic ledger), roomService, profile, dm, photos
  ├─ games/*       gameService, teenPatti, fruitWheel, pk  (crypto RNG, server only)
  ├─ *Store (pg*)  PostgreSQL access; tests use in-memory twins in tests/helpers
  └─ voice/        LiveKit JWT (own HS256), TURN credentials, live publish permission
PostgreSQL: authoritative data (users, wallets, ledger, rooms, seats, messages, gifts, games).
Redis (optional): Socket.IO adapter only. Room presence/PK state is still in process memory (single instance).
```
Build step: `scripts/build-frontend.js` takes `source/VoxLiva-Clean-Fixed.html`, applies each patch in `frontend/` (each `find` must match
exactly once or the build fails), also patches JS inside the base64-embedded games, and writes `public/index.html`.
`scripts/verify-ui.js` checks that everything outside the changed `<script>` blocks is byte-identical to the original.

Trust model: the client never sends who it is. Identity comes from the access token (REST) or the authenticated socket; prices, balances,
random results and permissions are decided on the server.
