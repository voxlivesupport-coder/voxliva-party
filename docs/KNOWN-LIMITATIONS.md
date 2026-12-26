# Known limitations and OWNER DECISIONS

Not verified (no way to run here): PostgreSQL (all SQL), express runtime and real Socket.IO transport, LiveKit audio, Redis, SMS, Firebase, Termux/Android, `npm install` itself.
Owner decisions:
1. **Level Up Racing pays ~210% on average** (HTML table). Players can mint diamonds; `RACING_DAILY_CAP` only limits the speed. Change `racingPayouts` before real launch.
2. Gift receiver beans = diamond price (1:1, assumed). 3. No way to obtain diamonds except admin adjust (the HTML has no recharge screen).
4. 7- vs 8-digit user IDs. 5. Red packet resets at UTC midnight.
Functional gaps still open: music/video sync in rooms, SVIP/level/CP/inventory screens, Firebase/Google sign-in in the client, Teen Patti ranking/jackpot (shows empty, not fake), image/voice DMs, customer-service inbox, Birthday/"Bd" reward (disabled), Agora (not implemented), real multiplayer Ludo (client game vs bots, no stakes).
Scaling: one instance only (presence, PK state, round loops are in memory). A page reload loses a rocket animation already paid.
Teen Patti/Greedy Baby results are polled every 0.8 s.

## Invite / referral screen (v-inv) — NOT implemented (owner decision)
The screen's printed rules (invite 1 friend = 300,000 diamonds; friend's recharge >= 600,000 = 300,000; 5% of friends' gifts) are very large payouts, VoxLiva has no recharge flow, and the sign-up UI has no field for an inviter. Nothing is credited: the Withdraw button only says rewards are not available (patched), and the device no longer adds diamonds. The static banner text "Rishika has won 27020 diamonds" is part of the original HTML and is still shown unchanged; hiding it changes the original design, so it needs an owner decision.
