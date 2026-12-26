# Troubleshooting
| Symptom | Cause / fix |
|---|---|
| `[config] FATAL: DATABASE_URL is required` / `JWT_SECRET must be set` | fill `.env` |
| `/ready` returns 503 `database_unavailable` | wrong URL, SSL needed (`DATABASE_SSL=true`), DB not reachable |
| Migration failed | read the message; fix and re-run (each migration is transactional) |
| Page loads but "Realtime connection is unavailable" | `/socket.io/socket.io.js` not served — server not running or proxy blocks websockets |
| No sound in a room | `/ready` `features.voice` false (LiveKit vars), `/vendor/livekit-client.umd.js` 404 (run `npm install`), HTTPS missing for the mic, or you are not on an unmuted seat |
| OTP "not available" | no SMS provider configured (by design) |
| Photos disappear after deploy | no Volume on `UPLOAD_DIR` |
| Users see each other only on one server | multiple instances — run one |
| `npm run build:frontend` says a patch matched 0 times | `source/` HTML changed; update the patch (the build never guesses) |
| Create ID or Create Room fails with "Something went wrong" | database is missing a migration. Restart the server (it migrates at start) or run `npm run migrate`; read the `[migrate]` line in the log |
| Profile photo does not change | file must be JPEG/PNG/WebP and under 5 MB after resizing; check the toast text and the server log |
| "Something went wrong" on Create ID / Create Room / photo | run `npm run doctor` and read the FAIL line; or set `EXPOSE_ERRORS=true` in `.env` and restart so the app shows the reason |
