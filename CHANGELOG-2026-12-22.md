# 2026-12-22
- Level: derived from user_stats.gifted and sent in seat/member/profile payloads; room is refreshed after each gift.
- Seats query no longer returns nothing when SIP is disabled.
- LiveKit: no republish on every UI sync; raw mic when no music/effect; no publish before connected; queued restart.
- Screen stays on (Wake Lock; FLAG_KEEP_SCREEN_ON in prepare-android.sh).
- Other-user profile: SVIP badge sits in the level row.
- tests/voiceFrameFx.test.js: one source-text assertion updated for the renamed variable.
Not verified: PostgreSQL, real LiveKit, real devices, Android build. Nothing deployed.
