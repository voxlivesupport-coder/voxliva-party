# 2026-12-19 — SIP 1–8 recharge membership integration

## Behaviour
- Added a separate SIP 1–8 membership system. Existing SBIP/SVIP administration, wallet balances and recharge flows are not replaced.
- Eligibility is accumulated from completed Seller Recharge rows and approved Online Recharge requests only. Pending/rejected online requests are excluded.
- Membership thresholds use the fixed qualification conversion of 10,000 eligibility diamonds per currency unit: 2,000 / 4,000 / 12,000 / 24,000 / 48,000 / 96,000 / 192,000 / 384,000.
- The qualification ledger is backfilled from existing seller recharge and approved online recharge records. Source references are unique and replay-safe.
- Default tag validity is 30 days. Default renewal policy is `manual`; the admin can explicitly select renewal on a later eligible recharge. Lifetime recharge qualification remains stored after the tag expires.
- Verified refunds can be recorded by an authorized admin against an original eligible recharge. Partial refunds reduce SIP eligibility; the refund record does not modify the immutable Diamond wallet ledger.
- Admin can enable/disable SIP and levels, edit thresholds, tag labels, colors, badge paths, animation, validity and renewal policy; search users; inspect verified recharge records; manually set/revoke memberships; and record verified refunds. Admin changes are audited.
- Profile API, own-profile membership modal, and room seat payloads now include active SIP badge/color/animation data. Animated names use a restrained three-color gradient cycle. No profile frame is granted by SIP.

## Badge assets
- The supplied composite image was split into seven independent transparent PNG assets under `public/assets/sip-badges/`.
- The supplied image contains SVIP1–SVIP7 artwork only. SIP8 has no supplied artwork and therefore defaults to a text/color tag until an SIP8 badge asset is provided or configured.

## Files changed
- `database/migrations/030_sip_memberships.sql`
- `server/sip/sipService.js`
- `server/routes/sip.js`
- `server/app.js`
- `server/seller/sellerService.js`
- `server/routes/seller.js`
- `server/recharge/rechargeService.js`
- `server/auth/permissions.js`
- `server/auth/pgProfileStore.js`
- `server/services/profileService.js`
- `server/rooms/pgRoomStore.js`
- `server/sockets/hub.js`
- `public/admin.html`
- `public/index.html`
- `public/js/vox-tags.js`
- `public/js/vox-userprofile.js`
- `tests/sipMembership.test.js`
- `public/assets/sip-badges/sip-1.png` through `sip-7.png`

## Verification
- `node scripts/check-syntax.js`: PASS.
- `node scripts/build-frontend.js`: PASS (224 build patches applied).
- `node scripts/verify-ui.js`: PASS; approved UI baseline markup/CSS preserved.
- `npm test`: PASS — 614 tests, 0 failures.
- Live PostgreSQL migration execution and DB-backed integration tests were not run in this environment because the PostgreSQL driver/runtime and production database connection are not present. Run `npm install` and then `npm run migrate` in the intended Termux/deployment environment after taking a database backup.

## Notes / limits
- The existing Online Recharge flow is manually verified by Finance Admin; only approved requests are counted. There is no automatic UPI provider integration in this project.
- A recorded SIP refund reverses membership qualification only. It must be entered only after the actual financial refund has been verified/processed in the relevant payment system; it does not itself debit the wallet or issue a payment refund.
- SIP does not implement the separate Room Mic Layout (9/13/17/21 seat) feature. No unrelated room seat-capacity schema or voice-room UI was changed in this membership task.
