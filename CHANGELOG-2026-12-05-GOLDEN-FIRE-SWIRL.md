# VoxLiva — 2026-12-05: Golden Fire Swirl premium profile frame

## Frame catalog and purchase rules
- Removed the previous Seller, Gold Halo, Ocean, Rose, and Emerald frame catalog and unused Seller/ring artwork generators.
- The only frame in the catalog is `golden_fire_swirl` (Golden Fire Swirl).
- Server-side price: 500,000 diamonds. Server-side duration: 15 days from purchase.
- Purchase debits the server wallet through the existing idempotent wallet transaction and extends an active ownership period by 15 days on renewal.
- Frame ownership/equip state remains PostgreSQL-authoritative. The old frame ownership rows are cleared by migration 006; old equipped frame IDs are cleared.

## Animation and profile display
- Bundled the supplied `golden_fire_swirl_frame.svga` at `public/assets/golden_fire_swirl_frame.svga`.
- Uses the SVGA Web Player 2.3.2 browser runtime and plays the SVGA asset in canvas layers rather than treating the binary file as an image.
- The user profile view displays the equipped animation around the profile avatar.
- Profile `Events` lists purchased Golden Fire Swirl frame records. The event does not display the remaining time or expiry.
- Open profiles refresh frame state every 15 seconds so other viewers see equip/expiry changes without reopening the profile.

## Shop timer and expiry
- Remaining time is rendered only inside Frame Shop / My Items.
- No expiry/countdown is rendered on the profile or Events panel.
- Server background cleanup runs every 10 seconds and clears expired `user_frames` rows and `users.equipped_frame`; profile/store reads also clean expired ownership.

## Database migration
- Added `database/migrations/013_golden_fire_swirl_frame.sql` to create purchase-event history and reset the previous catalog ownership.
- Normal server startup applies migrations when `AUTO_MIGRATE` is not `false`.

## Verification
- `node scripts/build-frontend.js`: passed.
- `node scripts/check-syntax.js`: passed.
- `npm test`: 292/292 passed (including new frame catalog and SVGA asset checks).
- The SVGA file was decompressed and its embedded PNG sprite inspected.
- Real PostgreSQL migration/runtime, CDN availability, and playback on a physical Android device were not testable in this build environment; verify these on the deployment host/device after updating.
