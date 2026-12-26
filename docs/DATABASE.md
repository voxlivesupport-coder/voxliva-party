# Database (PostgreSQL)

Migrations: `database/migrations/001_core.sql … 008_medals.sql`, applied in order by `npm run migrate` (each in a transaction, recorded in `schema_migrations`).
Tables: users, refresh_tokens, otp_codes, follows, profile_visits, rooms, room_admins, room_seats, room_bans, room_messages, dm_messages,
wallets, wallet_ledger, gifts_catalog, gift_transactions, user_stats, game_state, user_frames, lucky_bags, lucky_bag_claims, audit_log.

Money rules enforced in the database, not only in code:
- `wallets.diamonds/beans` have `CHECK (>= 0)`.
- Every change writes one `wallet_ledger` row (delta, balance_after, kind) in the same transaction, wallets locked `FOR UPDATE` in ascending id order.
- `UNIQUE (user_id, currency, idempotency_key)` on the ledger and `UNIQUE (sender_id, idempotency_key)` on gifts make retries safe.
- One seat per user per room (`uq_room_seat_user`).
`gifts_catalog` is seeded from the HTML (`003_gift_seed.sql`); receiver bean reward is seeded 1:1 with the diamond price — an assumption to confirm.
**Status: all SQL is UNVERIFIED against a real server.** Run `npm run test:integration` on a test database first.

## 006_privacy.sql
`users.hide_visitor_records`, `users.avoid_disturbing`, `users.hide_online_status` (BOOLEAN NOT NULL DEFAULT false). Toggles on the SVIP Settings screen. Presence snapshot is taken at room join, so a change applies from the user's next room join.

## 007_room_follows.sql
`room_follows(user_id, room_id, created_at)` — primary key (user_id, room_id), cascades on user/room delete. Used by `/api/rooms/:id/follow`.

## 008_medals.sql
`users.worn_medals JSONB NOT NULL DEFAULT '[]'` — selection of worn medals (max 10, validated in `profileService`). UNVERIFIED on real Postgres.

- 009_owner_top_seat.sql: seat_index 0-8; seat 8 = owner top seat (added to existing rooms).

## Migration 010 — PK battles
- `pk_battles`: one row per battle (room, mins, ends_at, status running|finished, team1/team2 score, winner 0=Team 1, 1=Team 2, -1=draw). A partial unique index allows only one running battle per room.
- `pk_gift_scores`: one row per scored gift transaction. `gift_tx_id` is UNIQUE, so a gift can never be counted twice, even across retries/restarts.
