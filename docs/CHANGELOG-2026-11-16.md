# VoxLiva update — 2026-11-16

## Implemented in this update
- Added `public/js/vox-home.js`: server-data-driven Mine/Recent/Followed Rooms/Followed Users and Popular room cards. The home page now renders the current user's own open room separately, hides Create Room after the server confirms that the user already owns an open room, and lists other rooms below the Recent filters. Popular rooms use live room records ordered by online count. No screenshot names, photos, user IDs, or room records are embedded.
- Added responsive premium card styling for home and Popular, with image fallbacks and text-safe DOM rendering.
- Improved LiveKit remote audio attachment with autoplay/playsinline and explicit play attempt, reconnect/reconnected handling, and a non-layout audio container.
- Refreshed the room seat surface with a circular translucent premium treatment; seat geometry remains circular.
- Fixed the home list refresh after the authenticated profile finishes loading.
- Added a portable Playwright dev dependency and removed the hard-coded `/opt/npm-tools/...` fallback from browser test scripts.

## Verification in this environment
- `npm test`: 164/164 pass (includes two new static home-layout checks).
- `npm run check`: pass.
- `npm run verify:ui`: pass; built-page markup/CSS still matches the source baseline. The new home CSS is loaded from a separate client script.
- Browser E2E: not run because Playwright is not installed in this offline environment. `npm install` / lockfile generation timed out because package registry access was unavailable.
- PostgreSQL, real Socket.IO, LiveKit/TURN, Redis, SMS/Firebase, Android Termux and Railway deployment remain unverified.

## Still blocked on owner/provider inputs
- Recharge plans: exact INR amount -> Diamond quantity mapping.
- Payment gateway: Razorpay, PhonePe, Cashfree, or another provider. A real payment must not credit diamonds until the provider's signed webhook is verified and the payment is captured; no fake/manual success path was added.
- Racing economy remains owner-decision: current expected payout is inflationary (~210% average return).

## 2026-11-22 — room presentation, owner seat and game retry safety
- Fixed room-list photo containers with hard fixed dimensions, clipping, centered `object-fit: cover`, and explicit image bounds so tall profile images cannot stretch the room card.
- Reserved seat index 0 as the owner throne; room admins, site admins and members are denied by the server. Updated room/voice tests for the new rule.
- Added retry-safe idempotency-key reuse for Greedy Baby and Teen Patti bets after network/API failures, preventing a retry from charging twice if the original response was lost.
- Added a premium teal speaking halo for active speakers and the owner avatar, with reduced-motion support.
- Updated the YouTube player page to send an origin referrer policy and include the parent widget referrer in the player URL.
- Validation: syntax check passed; 176/176 unit tests passed; UI markup verification passed. Browser E2E could not run in this environment because Playwright is not installed. Real YouTube playback, PostgreSQL concurrency, and multi-device voice still require live-device/integration testing.
