# LiveKit deployment

## Simplest path: LiveKit Cloud

1. Create a project in LiveKit Cloud and copy its WebSocket URL, API key and API secret.
2. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` only in the VoxLiva server environment.
3. Keep `VOICE_PROVIDER=livekit`. Set `VOICE_TOKEN_TTL_SECONDS` between 60 and 600 (the server clamps it to that range).
4. Configure the public webhook URL only after deploying the signed webhook receiver. Do not put the API secret in browser code.
5. Use LiveKit Cloud TURN initially; coturn is usually unnecessary for Cloud projects.

## Self-hosting

Deploy LiveKit with a publicly reachable TLS endpoint and UDP media ports. Typical defaults are TCP 7880 for API/WebSocket, UDP 7881 for ICE/TCP fallback, and UDP 50000-60000 for media. Exact ports depend on the selected LiveKit configuration and network mode; keep firewall rules aligned with that config. Configure API keys/secrets, TLS, TURN and webhook delivery. Do not expose the admin API without TLS.

## VoxLiva authorization model

- The room name is derived server-side from the room's public ID.
- A user must already be present in the room before requesting a voice token.
- Everyone in the room may subscribe; only a seated, unmuted user receives microphone publish permission.
- Tokens are short-lived (60-600 seconds); `canPublishSources` is restricted to `MICROPHONE`.
- Seat changes update participant permissions through the LiveKit RoomService. Kicked/removed users are removed from the SFU as well as Socket.IO presence.
- Room music/effects are mixed into the existing outgoing audio track by the client. This path needs device testing for clipping, latency and CPU load.

## Required real-device checks

Test at least three devices across Wi-Fi and mobile data: listener subscription, seat take/leave, mute/unmute, kick, room switch, Bluetooth route, screen lock/background, network loss/recovery and token expiry. Confirm no listener can publish and no kicked participant remains connected.

**Status:** server-side token/grant and RoomService request construction have unit coverage. A real LiveKit deployment and multi-device audio are **NOT VERIFIED** in this environment.
