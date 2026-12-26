# 2026-12-18 — Two new shop frames (200,000 Diamonds)
- `public/assets/golden_ring_frame.svga` (s04.svga) -> frame "Golden Ring"; `public/assets/emerald_ring_frame.svga` (vector_sample.svga) -> frame "Emerald Ring".
- `database/migrations/025_two_new_shop_frames.sql` adds both to `frames_catalog`: price 200000 Diamonds, active, permanent (no expiry). Migration only; no existing row changed.
- Run `npm run migrate` (or `bash scripts/termux-start.sh`) once; then the frames appear in the shop.
- Duration (permanent) and the avatar fit were chosen by me; both are editable in Admin Panel > Frame Management (price, duration, size, position).
