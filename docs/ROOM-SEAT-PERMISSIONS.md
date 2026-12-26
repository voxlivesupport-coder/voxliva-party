# Room seat permission matrix (current implementation)

Seat layout: indexes `0..7` are the eight numbered seats; index `8` is the owner/top seat.

| Action | Owner | Room admin | Site admin | Member |
|---|---:|---:|---:|---:|
| Take an open numbered seat | Yes | Yes | Yes, subject to room mic policy | Yes, subject to room mic policy |
| Take a locked numbered seat | Yes | Yes | Yes | No |
| Take owner/top seat | Yes | No | No | No |
| Leave own seat | Yes | Yes | Yes | Yes |
| Lock/unlock numbered seat | Yes | Yes | Yes | No |
| Mute/unmute numbered seat | Yes | Yes | Yes | No |
| Kick occupant from numbered seat | Yes | Yes | Yes | No |
| Close room | Yes | No | Site moderation path only | No |
| Assign/remove room admin | Yes | No | Site-admin override path | No |
| Kick/block room member | Yes | Yes, except owner/other admins | Yes | No |

## Concurrency and reconnect

PostgreSQL seat mutations are serialized by locking the parent room row (`SELECT ... FOR UPDATE`) before changing seat rows. The conditional seat update and unique `(room_id,user_id)` index remain final constraints. Room close uses the same parent-row lock and clears seats in one transaction. The unit concurrency test uses the in-memory store only; PostgreSQL race behavior still needs the real-DB integration test.

Socket disconnect seat grace is configurable through `ROOM_RECONNECT_GRACE_MS` (default 25 seconds, clamped to 5-60 seconds). A reconnect inside the grace window reuses the existing presence entry; expiry frees the seat.

## Not implemented in this matrix yet

Seat request/approval, direct seat invitations, moving another user between seats, co-host role distinct from room admin, room-wide mute, and versioned full-snapshot/delta sequence numbers are not exposed as complete UI/API workflows. Do not represent these as available until implemented and tested.

## Real PostgreSQL concurrency test

```bash
VOX_SEAT_TEST_DATABASE_URL='postgres://.../voxliva_test' npm run test:seat-concurrency
```

Use only a disposable database whose name contains `test` or `verify`. The script creates three retained test users, creates a room, races two users for seat 0, asserts exactly one winner, closes the room and asserts all seats are empty. It has not been run in this environment.
