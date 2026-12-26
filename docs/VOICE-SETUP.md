# Voice (LiveKit) and TURN

Real audio uses LiveKit (SFU). Socket.IO carries no audio. Only LiveKit is implemented (no Agora).
1. Create a LiveKit Cloud project (or self-host). Set `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
2. TURN (needed behind strict NATs/mobile carriers): LiveKit Cloud includes TURN; for your own, set `TURN_URLS` with either `TURN_USERNAME/TURN_CREDENTIAL` or a coturn `TURN_SHARED_SECRET` (time-limited credentials).
3. `/ready` shows `features.voice: true` when configured. Without it rooms work but there is no audio, and the client shows a message.
Rules: a user may publish only while seated on an unmuted seat; the token is fetched again whenever the seat state changes; leaving/closing/kick disconnects.
The browser SDK is served from `node_modules/livekit-client/dist/livekit-client.umd.js` at `/vendor/livekit-client.umd.js` — check the file exists after `npm install` (404 otherwise).
Mic needs HTTPS (or localhost) in browsers. **UNVERIFIED with a real LiveKit server.**

## Signed webhook

Configure LiveKit to POST events to `https://YOUR_DOMAIN/api/webhooks/livekit`. VoxLiva accepts the LiveKit `application/webhook+json` content type and verifies the Bearer JWT signature, configured API-key issuer, expiry/not-before and SHA-256 of the exact raw request body before processing. `participant_left` clears the room's stale speaking-ring state. Do not place webhook requests behind user JWT authentication.
