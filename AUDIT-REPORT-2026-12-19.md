# VoxLiva UI / Room / Frame Audit Report
Date: 2026-12-19

## Scope and data safety
- Source archive audited: `voxliva_updated (2).zip`.
- The eight supplied screenshots were treated only as visual/behaviour references.
- No screenshot usernames, IDs, balances, follower counts, levels, badges, or other personal values were copied into the project.
- No production database was connected or modified. No user data, wallet balance, frame ownership, or account records were changed.
- No new product feature was added.

## Completed source corrections
1. **Room equipped-frame rendering**
   - The room seat renderer previously selected a frame only for the current/local user (`frameActive()`).
   - It now uses the `frame` value included in each server seat record, and mounts that frame for any seated account.
   - Frame sizing and label spacing now use the seated account's frame ID, avoiding references to the local user's inventory while rendering another user's frame.
   - This addresses a client rendering gap that could make another user's Emerald Ring / Golden Ring disappear from room seats after room state refreshes.
   - Persisted ownership/equipped state remains server-authoritative; no database rows are rewritten by this change.

2. **Profile content scrolling**
   - The lower profile content panel now has its own vertical, touch-friendly scroll behaviour and contains overscroll within that panel.
   - The upper identity/header section remains outside that scrolling panel.

3. **Room owner popup**
   - The Owner popup's Profile action now opens the real server-backed owner profile rather than showing a placeholder toast.
   - If the owner ID is unavailable, the UI reports that the profile is not available rather than constructing a fake ID.

4. **Regression coverage**
   - Added `tests/roomProfileFrameRegression.test.js` for the above source-level behaviours.

## Test results
- `node scripts/build-frontend.js`: PASS (218 build patches applied).
- `node scripts/check-syntax.js`: PASS.
- `node scripts/verify-ui.js`: PASS; approved baseline markup/CSS preserved. Script blocks changed as expected.
- `npm test`: PASS — 577 tests, 0 failures.
- New targeted regression tests: PASS — 3 tests, 0 failures.

## Not verified / pending acceptance
The following cannot be honestly marked complete in this sandbox:
- Live PostgreSQL migration/schema execution and real account frame ownership/persistence across leave/rejoin/seat change.
- Live Socket.IO multi-client observation proving that all other users see each equipped frame.
- Browser/device visual acceptance for profile scrolling, owner popup, other-user popup, and admin popup at real Android viewport sizes.
- End-to-end owner/admin action attempts against a running authenticated backend, including direct unauthorized API/socket requests.
- Room Admin popup's full reference parity (including every requested action and visual detail) and the Owner popup's complete reference parity (frame, heart effect, gender, bio, badges).
- Real production verification of profile country flag, badges, and counts against a live account.

## Important release note
This is a targeted UI/frame correction and regression-tested source update, **not a certification that the entire seven-section master request is fully complete or production-ready**. The remaining items above require a running environment with the real database, multiple authenticated clients, and Android/browser visual testing.
