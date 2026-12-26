# REST API

All responses are JSON: `{ "success": true, ... }` or `{ "success": false, "error": "<code>", "message": "..." }`.
Auth: `Authorization: Bearer <accessToken>` on everything except `/health`, `/ready`, `/api/auth/{register,login,device-register,otp/*,firebase,refresh}`.
Admin-only: `POST /api/admin/wallet/adjust` (role `admin`, bootstrap with `ADMIN_PUBLIC_IDS`). Money-moving routes require an `idempotencyKey`.

| Method | Path | Purpose |
|---|---|---|
| GET | /health, /ready | liveness; readiness (DB check, shows enabled features) |
| POST | /api/auth/register | account with password |
| POST | /api/auth/device-register | one-tap device account (disable with AUTH_ALLOW_DEVICE_ACCOUNTS=false) |
| POST | /api/auth/login | identifier (public ID / mobile) + password |
| POST | /api/auth/otp/send, /api/auth/otp/verify | SMS OTP (needs SMS provider) |
| POST | /api/auth/firebase | login with a Firebase ID token (needs service account) |
| POST | /api/auth/refresh, /logout, /logout-all | session tokens |
| GET | /api/auth/me, /api/auth/sessions | current user, active sessions |
| GET/PATCH | /api/users/me | own profile |
| GET/PATCH | /api/users/me/settings | privacy toggles `{hideVisitorRecords, avoidDisturbing, hideOnlineStatus}` (booleans only) plus `wornMedals` (array of up to 10 unique ids matching `^[a-z]{1,8}\d{0,3}$`; the server stores the selection only, medal ownership rules live in the UI) (toggles are enforced server-side: no visit row, DM 403 `recipient_restricted` unless recipient follows sender, hidden from room member list/join events) |
| PUT | /api/users/me/photo | profile photo upload (validated, size-limited) |
| GET | /api/users/me/followers, /following, /visitors | social lists |
| POST/DELETE | /api/rooms/:id/follow | follow / unfollow a room (room public id; not your own; idempotent) |
| GET | /api/users/me/following-rooms | rooms I follow (`?limit&offset`) |
| GET | /api/rankings?type=honor\|charm\|room&period=daily\|weekly\|monthly | ranking rows + my rank (from completed gift transactions; 15 s cache) |
| GET | /api/users/:id | another user's profile (records a visit) |
| POST/DELETE | /api/users/:id/follow | follow / unfollow |
| GET | /api/search | users and rooms by name or ID |
| GET | /api/support | customer-service contact (public card of the account in `SUPPORT_PUBLIC_ID`) or `{configured:false}`; records no profile visit |
| GET/POST | /api/rooms | list / create room |
| GET/PATCH/DELETE | /api/rooms/:id | read / update (owner/admin) / close (owner) |
| POST | /api/rooms/:id/voice | LiveKit join info (must be in the room) |
| GET | /api/messages, /api/messages/unread, /api/messages/:id | inbox, unread count, thread |
| POST | /api/messages/:id, /api/messages/:id/read | send DM, mark read |
| GET | /api/wallet, /api/wallet/ledger | balance, history |
| POST | /api/wallet/exchange | beans -> diamonds (fixed table) |
| GET | /api/gifts, /api/gifts/history | catalog, history |
| GET/POST | /api/checkin | daily check-in |
| POST | /api/games/red-packet, /api/games/race | red packet, Level Up Racing |
| GET/POST | /api/games/teenpatti, /api/games/teenpatti/bet | Teen Patti round state / bet |
| GET/POST | /api/games/fruitwheel, /bet, /undo, /leave, /leaderboard, /records | Greedy Food Wheel |
| GET/POST | /api/store/frames, /api/store/frames/:id/buy, /api/store/frames/equip | frame store |
| POST | /api/admin/wallet/adjust | admin balance change (reason required, audited) |
