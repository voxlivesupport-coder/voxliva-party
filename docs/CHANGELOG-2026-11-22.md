# VoxLiva fixes — 2026-11-22

## Applied in this candidate
- Removed the hard-coded demo Vehicle / Frame / Medal inventory entries. Inventory now starts empty instead of showing assets the account has not earned.
- Removed the fabricated default Rose / Bullion gift counts from the profile inventory. Real gift receipt events continue to populate gift counts.
- Improved YouTube iframe embed parameters with the current origin and widget referrer, eager loading, playback permissions, and a standards-compatible `origin` referrer policy. The existing external YouTube open action remains available.
- Fixed the microphone mute indicator: the existing `.ib.off::after` crossed-line style is now enabled whenever the local mic is off, including realtime room state updates.
- Made the registration hourly limit configurable (`AUTH_REGISTER_MAX_PER_HOUR`, `AUTH_REGISTER_WINDOW_MS`) and raised the normal app-config default to 30 per IP per hour to reduce false positives for users sharing mobile-carrier NAT addresses. Rate limiting remains enabled.
- Added regression checks for these changes.

## Verification in this environment
- `npm test`: 173/173 pass (in-memory/unit tests only).
- `npm run check`: pass.
- `npm run verify:ui`: pass; original markup and CSS remain byte-identical, only script blocks changed.
- `npm run build:frontend`: pass.

## Not certified as production-ready yet
This environment has no configured live PostgreSQL, Redis, SMS, Firebase, LiveKit or TURN service and cannot verify real Android WebView playback/audio, database migrations, two-device voice, or provider restrictions. YouTube videos whose owners disable embedding, are age/region restricted, private, or removed cannot be forced to play inside an iframe; use the existing Open in YouTube action for those videos.

The original project has no persistent vehicle-ownership/gifting API or vehicle catalog. The hard-coded vehicle was removed rather than falsely granting it. Frame purchases are server-backed; medal eligibility is currently calculated by the existing profile progression rules. A complete earned-vehicle award flow requires a product rule and backend ownership schema, which are not present in this ZIP and have not been invented here.
