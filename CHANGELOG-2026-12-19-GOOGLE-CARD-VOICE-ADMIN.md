# VoxLiva 2026-12-19 — Google card, voice hardening, admin seed
- Login: "Continue with Google" opens a VoxLiva "Choose an account" card; its button opens Google's own popup (frontend/googleCardPatches.js, googleSignIn.client.js).
- Voice (public/js/vox-voice.js): tap-to-unlock works from inside the room iframe, failed peers show a message, ICE restart, LiveKit token refresh when a seat is un-muted later.
- Admin: scripts/seed-admin.js (ID 25802580 / password from .env, default test password - CHANGE before launch). Runs from START-VOXLIVA-TERMUX.sh; also `npm run seed:admin`.
- Tests: npm test 597 pass; mesh voice e2e pass.
- NOT verified: real LiveKit/TURN, real PostgreSQL seed run, admin controls against a real DB, real Google popup.
