# God of Power — 2026-12-26

## Added
- A persistent, platform-assigned God of Power grant keyed by the user's internal account row and managed from Admin → Security & Control → God of Power.
- Only Super Admin can grant/revoke; a reason is required and the action is step-up protected and audited.
- God of Power receives server-side room moderator permissions across rooms, can enter PIN-locked rooms, take the owner throne seat, manage room admins, room settings/lock, seats, and remove the room owner.
- Ordinary room moderators cannot kick a God of Power account or remove it from a seat. A blocked attempt sends an `official:notice` event to the protected account.
- God of Power can globally ID-ban/unban and DP-ban/unban ordinary user accounts, and ban/unban supported room themes platform-wide. Platform admin accounts and the actor's own account are protected from user-ban actions.
- All God of Power grants/revokes and in-room user/theme actions are written to audit tables.
- Migration `912_god_of_power.sql` is additive. It does not delete or rewrite existing user, wallet, room, or membership data.

## Verification
- `node scripts/check-syntax.js`: passed.
- `npm run build:frontend`: passed.
- `npm run verify:ui`: passed; approved baseline markup/CSS unchanged.
- Targeted room, admin-security and SVIP live tests: 22/22 passed after adding God of Power coverage.
- Full suite: the first run reported 629/630; its sole failure was a structural test expecting the `REAL` object to begin with `idban`. The order was corrected and that test passed in the targeted run. A later full-suite rerun exceeded the build runner time limit while still running; full-suite status remains unverified.
- PostgreSQL migration verification and release preflight could not run in this build container because project dependencies (`pg`) are not installed and no PostgreSQL instance is available.

## Deployment
Run the normal migration runner (`npm run migrate`) during deployment. Do not manually drop or recreate tables. Verify `god_of_power_grants`, `god_of_power_audit`, and `god_of_power_theme_bans` exist before assigning the first user.
