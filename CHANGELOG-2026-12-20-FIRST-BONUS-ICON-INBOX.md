# 2026-12-20 — first-ID bonus, default cat icon, Message box, salary check
Run `npm run migrate` (new 031_signup_bonus_claims.sql), then `npm run build`.

## 1. New ID: cat icon + 500,000 Diamonds, first ID only
- Old 50,000,000 bonus removed. `SIGNUP_DIAMONDS` default = 500,000 (.env.example updated — change your real .env too if it sets the old value).
- Paid only for the FIRST account of a device / Google e-mail / phone. Claims live in `signup_bonus_claims` (no FK, survive account deletion). 2nd ID on the same device = 0 Diamonds, no ledger row.
- The app sends a stable per-install `deviceId` (public/js/vox-api.js). A request without a valid deviceId (and without e-mail/phone) gets no bonus.
- Every new account gets `/assets/default-avatar.webp` (your cat, circle-cropped) as its picture; a picture chosen at sign-up replaces it. Migration also gives existing picture-less users the cat.
- DP ban now shows `/assets/banned-avatar.webp` (your BANNED picture); DP unban restores the cat. (Assumption: that is where the BANNED image belongs.)
- vox-frame.js ignores these two shared pictures when matching frames, so one user's frame can never appear on everybody with the default icon.

## 2. Messages
- Message tab (outside rooms) now lists real conversations: avatar, name, last message, time, red unread count; tap opens the chat. (public/js/vox-inbox.js)
- A new message while you are in a room (or anywhere) shows a top banner with a Reply box — answer without leaving the room; tap the banner to open the full chat.
- The open chat refreshes every 3 s. Notifications / Event / Family rows of the reference are NOT copied (as requested).

## 3. Salary check (read, simulated by tests — no code change)
Tiers, week close (Mon 00:00 IST), highest-tier-wins, self-gift block, per-receiver share, idempotent payout and retry-without-double-pay all behave correctly. Please confirm the tier table: payout/target ratio is 70% for tiers 1-2, 83-92% for 3-17 and 96.8% for tier 18 — tier 17 (890M → 790.5M) and tier 4-6 look low compared with neighbours. Tier 19 (1B) has no amount and is never paid automatically.

## Tests
`node --test tests/*.test.js`: 623/623 pass (3 new + signup tests rewritten; admin DP-ban test updated). NOT run: PostgreSQL migration/runtime, real phone.
