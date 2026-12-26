# Socket.IO events

Connect with `io({ auth: { token: <accessToken> } })`. Every client->server event takes `(payload, ack)`; ack is `{ ok: true, ... }` or `{ ok: false, error, message }`.
Identity and role come from the authenticated socket; permissions are checked per event on the server. `auth:expired` tells the client to refresh its token.

| Client -> server | Who may | Notes |
|---|---|---|
| room:join / room:leave | any user | join returns room, seats, members, history, PK and rocket state |
| room:update / room:close / room:kick | owner/admin (close: owner) | |
| seat:take / seat:leave | member | one seat per user; locked seats need owner/admin |
| seat:lock / seat:mute / seat:kick | owner/admin | kick/mute also try to revoke the LiveKit publish permission (best effort) |
| chat:send | member | persisted to room_messages; users banned from the room cannot join |
| gift:send | member | server prices, charges, credits; needs `idempotencyKey` |
| luckybag:send | member | server picks receivers and shares |
| pk:open / pk:start / pk:end / pk:close | owner/admin | server timer, scores from charged gifts |

| Server -> client | Meaning |
|---|---|
| seats:sync, seat:update | seat state |
| chat:message, chat:history | chat |
| room:member-joined / room:member-left / room:updated / room:closed / room:kicked | room lifecycle |
| gift:sent (custom video gifts also carry `video`), gifts:changed, luckybag:sent, pk:update, rocket:bar, rocket:launch | game/reward results (already paid server-side) |
| wallet:changed | client should re-read `/api/wallet` |
| dm:message | new private message |
| auth:expired | access token expired |

## Added 2026-11-23
| Event | Who | Notes |
|---|---|---|
| seat 8 (in `seats:sync` / `seat:update`) | owner | owner top seat; 9 seats total (0-7 numbered, 8 top) |
| media:video:set (client→server) | owner/admin | `{on,list[{t,id,title}],cur,loop}`; validated, rate-limited |
| media:video (server→room) | all | full state `{on,list,cur,loop,playing,startedAt,rev,serverNow}`; also in `room:join` ack as `video` |
| voice:roster-changed (server→room) | all | now carries `{members,speakers}` |
| members[].role / seats[].user.role | all | owner / admin / member |
