# Feature status (code-read + unit tests only; no Postgres, network, or phones available in this session)
| Area | Status |
|---|---|
| Auth, profile, rooms, wallet ledger, gifts, games (unit level) | A WORKING (360 unit tests pass; Pg stores unverified) |
| SVG frame upload + sanitizer (Illustrator/Inkscape DOCTYPE fix) | A/B WORKING at unit level; Pg path UNVERIFIED |
| SVGA validator | A WORKING (module); D MISSING: upload route, kind='svga' storage, admin UI |
| Bengali upload errors | B module added; not wired to UI |
| Client upload pre-check + progress | D MISSING |
| Frame shop/equip/room render | B WORKING per existing tests; profile avatar frame is a prior design decision (room seats only) |
| Seller Center (admin + user + atomic recharge + PDF/CSV) | B IMPLEMENTED, unit-tested on in-memory store; Pg SQL + UI on device NOT VERIFIED |
| Seller Treasure / Gorilla frames | B seeded INACTIVE at placeholder price 1; admin must set real prices |
| Custom video gifts | B exists (migration 012, tests); 30 MB/10.5 s policy not re-audited |
| LiveKit + TURN | E EXTERNAL CONFIG REQUIRED; code exists; NOT VERIFIED on phones |
| Redis rate limiting | D MISSING (memory-based) |
| Admin 2FA, page CSP | D MISSING |
| S3/R2 storage | D MISSING (local disk) |
| /health with DB | A DONE |
| Postgres migrations / integration tests | NOT VERIFIED (no Postgres here) |
| Device verification | F NONE |
