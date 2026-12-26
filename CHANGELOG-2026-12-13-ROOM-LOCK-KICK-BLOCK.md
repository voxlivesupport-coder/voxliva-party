# VoxLiva room controls update — 2026-12-13

## Changes
- Removed preset room theme/color selection from Room Settings and the owner quick menu.
- Room Settings keeps one room-picture upload control, room lock controls, room name, host name, announcement, and room ID.
- Added owner-only room lock configuration with a 4-digit numeric PIN. The PIN is stored as a salted scrypt hash.
- When locked, only the room owner bypasses the PIN. Room admins and site admins must enter the PIN too.
- Locked-room joins and reconnects require the PIN; the browser asks for it when needed and retains it only in page memory for reconnects.
- Changed the room Kick action to a persisted one-hour temporary kick.
- Added a permanent Block action using the existing room block table; blocked users stay blocked until a moderator unblocks them.
- Added an Unblock by User ID control in Room Settings.
- Added database migration `020_room_lock_and_timed_kicks.sql`.

## Verification
- `npm run check`: passed.
- `npm test`: 388 tests passed.
- `npm run build`: passed, including frontend build verification.
- `npm run test:e2e`: could not complete because Playwright is not installed in this build environment.
- PostgreSQL migration/runtime behavior still needs verification against the configured database.
