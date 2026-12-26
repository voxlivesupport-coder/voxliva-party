# 2026-12-18 — Seller Directory

- Added additive migration `028_seller_directory.sql` for seller WhatsApp contact and Official Seller flag.
- Added authenticated seller directory endpoint with active sellers only, ordered Official first; online state comes from live hub presence and respects hidden-online privacy.
- Added Admin Seller Center controls to add WhatsApp number, mark/unmark Official, and keep existing seller balance/rate/status controls.
- Added Wallet Seller List entry with seller profile photo/name/public ID, online/offline state, direct VoxLiva DM thread, and WhatsApp deep link.
- No sample seller data, phone numbers, IDs, or balances are seeded or copied from the reference screenshot.
- Diamond-only display; no coin recharge UI added. Existing seller prepaid Diamond ledger remains server-authoritative.
- Online card/UPI checkout is not enabled in this build: it needs the selected payment gateway account and verified server credentials/webhook configuration.
