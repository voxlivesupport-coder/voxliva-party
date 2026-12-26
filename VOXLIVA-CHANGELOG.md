# VoxLiva changelog — 2026-12-10 (partial pass on v4)
- NEW server/assets/svgaValidator.js: validates SVGA 2.x (zlib+protobuf header) and 1.x (ZIP/movie.spec), 8 MB cap, zip-bomb guard. Verified against the 3 shipped .svga files. NOT YET wired into the admin upload route.
- NEW server/assets/errorMessagesBn.js: Bengali messages for sanitizer/SVGA/shop error codes. NOT YET wired into admin UI responses.
- CHANGED /health now pings PostgreSQL (503 + database:"down" on failure). /ready already existed.
- NEW tests/svgaValidator.test.js (5 tests). Suite: 365/365 pass.

## Seller Center (added 2026-12-10)
- Migration 018 (additive): seller_accounts gets seller_code, display_name, balance, diamonds_per_100 (default 1,000,000 per 100 BDT, per-seller configurable), totals; new seller_ledger + seller_recharges (UNIQUE seller_id+idempotency_key).
- server/seller/*: BigInt math, one DB transaction: seller balance deduct + user wallet credit + both ledgers + recharge record. Rejects insufficient balance, self-recharge, banned/unknown user, suspended seller, non-integer diamonds.
- Routes: /api/admin/seller-center (create, +/- diamonds, rate, suspend/activate, ledger, report-file PDF/CSV); /api/seller/me, /recharge, /history, /report, /report-file.
- Admin panel: Seller Management now shows the Seller Center table (the older commission section is kept below it).
- User app: public/js/vox-seller.js adds "Seller Center" to Wallet for sellers only (balance, totals, recharge form, history, PDF/CSV).
- PDF is ASCII-only (IDs/numbers; Bengali names print as '?'). CSV keeps full Unicode names.
- Tests: tests/sellerCenter.test.js (10) on an in-memory transactional store. PostgreSQL SQL is UNVERIFIED.
