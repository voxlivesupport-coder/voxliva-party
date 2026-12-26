# What was taken from the old PingPong project (actual, not planned)

Finding: old `server.js` (10.4k lines) persists to JSON files; its Postgres schema was never executed and its wallet ledger module was not in the ZIP.
So VoxLiva's backend was **written new and Postgres-first**. Only two things were reused, both reviewed and rewritten for Postgres:
| Old file | Used for |
|---|---|
| sms/gateway.js, localGateway.js (design) | `server/auth/sms.js` (termux / http OTP delivery; never reports fake success) |
| games/teenPattiServer.js (hand evaluation) | `server/games/teenPatti.js` (cards/ranking); wallet, rounds and persistence are new |
Patterns informed (code not copied): security/* (token and OTP rules, rate limiting, headers), voice_sfu/* (LiveKit grants, TURN credentials), redis/socketAdapter (adapter wiring).
