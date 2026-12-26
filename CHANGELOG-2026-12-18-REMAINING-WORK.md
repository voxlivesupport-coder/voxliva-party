# Remaining-work implementation log — 2026-12-18

This is an implementation log, not a completion certificate. Items marked NOT VERIFIED require external services or devices.

## Voice / rooms

- Clamp LiveKit room token TTL to 60–600 seconds and restrict publishing source to microphone.
- Add signed LiveKit RoomService calls for permission changes, participant removal and targeted track mute.
- Remove kicked/removed participants from the LiveKit SFU in addition to Socket.IO presence.
- Add signed webhook receiver verifying API-key issuer, JWT signature, expiry/not-before and SHA-256 of exact raw body; accept LiveKit `application/webhook+json`.
- Clear stale speaking indication when a verified `participant_left` webhook arrives.
- Add browser online/foreground hard-disconnect recovery and Bengali reconnect/microphone permission UX.
- Serialize PostgreSQL seat mutations and room close with a parent-room `FOR UPDATE` lock; add configurable 25-second seat grace.
- Add coturn deployment config and LiveKit/TURN setup documentation.

## Wallet

- Require idempotency keys in the common wallet mutation helper and add keys to gift-receiver and lucky-bag-receiver ledger credits.
- Require an idempotency key for admin wallet adjustment and pass the UI-provided key through the route.
- Add seller top-up ledger idempotency key.
- Add migration 904 to make `wallet_ledger` append-only.
- Add read-only wallet reconciliation script and disposable-Postgres wallet concurrency script.

## Google Login

- Move Firebase public web configuration to environment-backed `GET /api/config/firebase`.
- Support Firebase Admin credentials through service-account JSON/base64, client email/private key, or `GOOGLE_APPLICATION_CREDENTIALS`.
- Enforce configured Firebase project, token audience/issuer, revocation, Google provider and verified email.
- Add case-insensitive unique email identity migration 905, safe linking and duplicate UID/email conflict handling, banned-user rejection and login audit log.
- Add Capacitor Firebase Authentication native Google sign-in path and setup documentation.

## Redis / Android / Railway / audit

- Add Redis adapter connection error/reconnect logging and close Redis clients at shutdown; document remaining single-instance limitations.
- Add Android preparation/signing scripts and debug/release APK/AAB GitHub Actions jobs; no artifacts were built.
- Make migration failure fatal at server startup; add Socket.IO/Redis graceful close path, migration verification script, Railway deployment guide, load-test templates and security audit findings.
- Update feature inventory, known limitations and test report.

## Verification

- `npm run check`: passed.
- `npm run build`: passed; 199 frontend patches; generated HTML 8,667,986 bytes.
- `npm run verify:ui`: approved markup/CSS baseline matched.
- `npm test`: 503 passed, 0 failed, 0 skipped.
- Real Postgres/Redis/Firebase/LiveKit/Android/Railway/load testing: NOT RUN.
