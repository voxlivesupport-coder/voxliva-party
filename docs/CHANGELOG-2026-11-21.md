# VoxLiva update — 2026-11-21

## What changed
- **Voice in rooms works without any extra service.** When `LIVEKIT_*` is empty the server now answers `POST /api/rooms/:id/voice` with `mode: "mesh"` and the client uses a built-in WebRTC mesh
  (signalling `voice:roster` / `voice:signal` over Socket.IO). Speakers = users seated on an un-muted seat; listeners only receive. LiveKit is still used automatically when configured.
  Root cause of "nobody can hear anybody": without LiveKit credentials the old build had no audio path at all.
- **Login-first startup is verified end to end.** A device without a server session always opens on the login page, then country → profile → ID → Home. Stale/demo caches never skip login;
  a valid session goes straight to Home; an expired session returns to login. New fix: if the session is valid but the cached profile is gone, the login wizard is dismissed instead of staying on top of a signed-in app.
- **Create Room button bug fixed (Home):** after a room disappeared the button stayed disabled with "✓ Room Created". It is now reset by the server-driven home renderer.
- `/ready` now reports `features.voice: true` and `features.voiceMode: "mesh" | "livekit"`. New env: `MESH_MAX_SPEAKERS`, `MESH_MAX_PEERS`.
- Tests: stale e2e selectors updated to the new Home layout; new `tests/meshVoice.test.js` (5), `tests/e2e/startup.e2e.js` (15), `tests/e2e/mesh-voice.e2e.js` (9, real WebRTC audio in headless Chromium).

## Verified in this environment (real runs)
`npm test` 169/169 · startup e2e 15/15 · bridge e2e 40/40 · room e2e 45/45 · mesh voice e2e 9/9 · verify-ui identical · first-screen pixel diff 0 · syntax OK.

## NOT verified (no network/Postgres/Redis/LiveKit here)
`npm install`, real PostgreSQL + migrations, real express/Socket.IO server, real phones/networks/TURN, real LiveKit, Firebase/SMS. "Continue with Google" on the login page is still UI-only
(it starts the onboarding wizard; real Google sign-in needs your Firebase web config).
