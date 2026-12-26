# VoxLiva fixes — 2026-11-23

## DB audit (done first)
- Schema reviewed: `room_seats` already has a UNIQUE (room_id, user_id) index (a user can never hold two seats in the DB) and `uq_rooms_owner_open` (one open room per owner). The duplicate ID was therefore NOT a DB problem.
- **Migration 009** (`009_owner_top_seat.sql`): seat index range 0–8. Seat **8 = owner top seat**. Existing rooms get seat 8 automatically. Run `npm run migrate`.

## 1. Two IDs for the owner (top + seat) — fixed
Cause: the client drew the owner on the big top avatar whenever the owner was *in the room*, and ALSO on the numbered seat the owner sat on.
Now the top avatar is a real server seat (index 8). Taking a numbered seat frees the top seat; taking the top seat frees the numbered one (server + client). The owner is on exactly one seat, live for everyone. Only the owner can sit on the top seat; it cannot be locked/muted/removed by others. Seat No.1 is now a normal seat.

## 2. Room control / roles unclear — fixed
Members and seats now carry the real role from the server (owner / admin / member). Member list shows `Owner`, `Admin`, `On mic (No.x)` or `In room`; admins get the Admin badge on their seat. Viewers no longer see their *own* frame or speaking ring on the owner's avatar.

## 3. Music only the player could hear — fixed
The music player's output is now mixed with the mic into the room voice stream (mesh voice), so everyone hears it. Requires the person playing to be on a mic seat (a toast tells them if not). LiveKit mode: not mixed (see limits).

## 4. YouTube / video not shared, sometimes not playing — fixed
Video state (list, current item, loop, on/off) now lives on the server (`media:video:set` / `media:video`). Owner/admin control it; everyone gets the same video; late joiners start at the current position; owner/admin devices advance to the next item when one ends. Viewers' local changes are reverted with a message. Player fallback: if autoplay-with-sound is blocked, it starts muted with a "Tap to unmute" button.

## 5. Lag / stutter — reduced
- Voice roster is computed once on the server and pushed to everybody (before: every listener queried the DB after each seat change). Pushes are coalesced.
- Room lookups for socket events are cached for 4 s (one DB read less per event).
- Duplicate-join race removed (role is loaded before the presence entry is created).

## 6. Multiple / ghost rooms — fixed
- `GET /api/rooms` lists only live rooms (someone inside) plus the caller's own room, one per owner.
- Client room list: one request at a time, stale answers can't overwrite newer ones, de-duplicated per room and per host.

## Verification in this environment
- `npm test`: 189/189 pass (unit + new sandbox tests that run the real room bridge). `npm run check`, `npm run build:frontend`, `npm run verify:ui` pass.
- NOT run here (no browser/Playwright, PostgreSQL, network, 2 phones): `npm run test:e2e`, `test:integration`, real two-device voice/music/YouTube. Please test on two real phones. The e2e mock scripts still describe the old 8-seat model and may need a refresh.

## Known limits
- Receiving a gift while on the top seat: the gift sheet can still target numbered seats and "all"; single-target gifts to the top seat are not offered (same as before).
- Video/room state is in server memory (single instance, like presence). A restart clears the video list.
- Music mixing is for the built-in mesh voice only.
- Speaking rings of OTHER people are still not shown (only your own).
