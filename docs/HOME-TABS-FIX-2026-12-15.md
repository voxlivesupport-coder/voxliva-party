# Home tabs (Recent / Followed Rooms / Followed Users) — 2026-12-15

## What was broken and why (root causes, found by tracing public/js/vox-home.js -> API -> hub -> DB)
1. **Recent** was not a history at all: the tab simply listed every open room. No table or code recorded room visits.
2. **Followed Rooms** only filtered the *first 50 open rooms* (GET /api/rooms?limit=50) by rooms the user had explicitly followed. A followed user's room was never added automatically, and anything beyond the first 50 rooms could never appear.
3. **Followed Users** was the same room list filtered by host id: no user list, no photo/frame, no ID, no online status, nobody who was not hosting a room.
4. The server had **no "online" concept**. The only presence was "inside a room". The browser socket opened lazily (first emit), so a person sitting on the Home page had no socket and could never be seen as online.
5. No real-time channel told followers anything about a followed user. The tabs only refreshed from a 15 s poll of the room list.

## Repair (existing infrastructure only: same Socket.IO hub, same tables, same Home layout / cards)
- **DB:** migration `023_room_recent.sql`: new additive table `room_recent(user_id, room_id, visited_at)` (PK = no duplicates, index for newest-first) + two indexes on `follows` (no-op if present). Why a table: no visit history existed. No data is touched or deleted. Trimmed to the newest 50 per user.
- **Recent:** written by the hub only on a genuine first entry into a room (not a repeat join, a second tab, a reconnect inside the grace period, a refresh, or a failed/blocked/wrong-PIN entry). `GET /api/home/recent` returns open rooms, newest first, without your own room, closed rooms, or rooms you are banned from.
- **Followed Rooms / Followed Users:** `GET /api/home/followed` returns the people you follow (real photo, active frame, name, ID, ONLINE/OFFLINE, current room, own open room) plus rooms you followed directly. Followed Rooms = the rooms those people are in (or own, shown OFFLINE), then directly followed rooms. "Hide online status" users look offline and in no room. Banned-from rooms are excluded. Locked rooms show 🔒 and keep the PIN flow.
- **Real-time (existing Socket.IO):** hub tracks online per user (6 s grace against blips). Followers join channel `fu:<followeeId>` at connect (one query per connection, not per event) and receive `home:presence {userId, online, roomId}` when a followed user comes online / goes offline / enters / leaves / switches rooms (a switch is one event). `follow:changed` refreshes after follow/unfollow on any device; `followChanged()` updates the live subscription at once (also across instances with the Redis adapter). Changing the privacy toggle re-announces the user. The page applies events locally (no request), fetches only when it must (unknown room / user), merges bursts into one request, registers listeners once, and refetches after a reconnect.
- **Client:** `VoxRoom.connect()` opens the socket right after login. `VoxSearch.open(id)` exposes the EXISTING profile screen to Home. Join uses the existing `ppOpenRoom`.

## Files changed
server: sockets/hub.js, routes/users.js, app.js, routes/home.js (new), services/homeService.js (new), home/pgHomeStore.js (new)
database: migrations/023_room_recent.sql (new)
client: public/js/vox-home.js, vox-room.js, vox-api.js, frontend/homePatches.js (new), scripts/build-frontend.js, public/index.html (rebuilt)
tests: tests/home-tabs.test.js (new, 22 tests)

## Behaviour changes you should know
- Recent now starts EMPTY and fills as you enter rooms (it no longer lists every open room; those are still under Popular).
- Followed Users now lists every person you follow, not only hosts.

## Verified here (sandbox, no PostgreSQL / browser / phone)
npm run check OK; npm run build OK; npm test 449/449 (22 new: service logic, hub presence/grace/subscriptions/recent-recording, and the REAL vox-home.js in a fake DOM).
NOT verified here: the SQL in pgHomeStore.js against real PostgreSQL; on-screen look; two real devices; multi-instance deployments (presence is per Node process, as room presence already was).

## Deploy
bash scripts/backup-db.sh  ->  unzip over the project  ->  bash START-VOXLIVA-TERMUX.sh (runs `npm run migrate`, which applies 023 automatically).
Rollback: re-extract the previous ZIP. 023 is additive; the unused table is harmless.
