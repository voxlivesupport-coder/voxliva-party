# VoxLiva — repair 2026-11-28

1. **PK points were never counted on the real database.** pg returns BIGINT ids as text; the wallet's gift shares carry numbers, so `seatOf.has(sh.userId)` was always false (`server/sockets/hub.js`). Ids are now compared as text. Regression test: `tests/persist-2026-11-28.test.js` (fails without the fix).
2. **Room settings vanished after leaving the room.** Room Settings "Save" only changed the device copy. Now (live room, owner/admin) name, announcement, preset badge and theme go through `room:update`; the cover photo is uploaded to the server (`PUT /api/rooms/:id/photo`, new `photoService.saveImage`, `hub.roomUpdated`) and stored in `rooms.photo_url`. Server theme list now matches the client's 12 themes.
3. **Same data shown for different accounts / rooms.** The room state was one shared localStorage key (`vr_state_v2`) for every account and room on the phone; now `vr_state_v3:<account>:<room>`. A live room never starts from remembered seats / cover / gift ranking. `vl_gifts` is per account. When a different account logs in on the phone, all per-account caches are purged (`VoxApi.scopeToUser`), and on logout too.
4. **Gift ranking (day/week/month) lost on leaving.** It was built from a local list. The join snapshot now carries the last 31 days of gift rows from the database (`contrib`), and the room gift lines list grew from 30 to 60.

No migration needed. Not verified here (no PostgreSQL/browser): the new SQL (`roomContrib`), the real upload through Socket.IO/Express, the UI on two real phones.
Known limit: a custom picture badge / custom picture background chosen in a live room is still device-only (server stores preset badges/themes only).
