# VoxLiva — Feature Inventory (Phase 1 result)

> **Note:** the Status columns below describe the ORIGINAL HTML (all demo/localStorage) as analysed in session 1. Current implementation status per feature is in `TODO.md`, `PROJECT_STATUS.md` and `docs/GAMES.md`; open gaps are in `docs/KNOWN-LIMITATIONS.md`.

Source: `VoxLiva-Clean-Fixed.html` (5.6 MB, single file). Analysed 2026-11-09.
Status legend: **DEMO** = works only on-device (localStorage/Math.random), **NEW** = backend must be written, **REUSE** = adapt from old PingPong module, **CFG** = needs external credentials.
Nothing below is implemented yet; this file is the contract for the implementation phases.

## A. Structure of the HTML
| Part | Description |
|---|---|
| Main app | 22 screens: v-home, v-me, v-prof, v-user, v-search, v-msg, v-wallet, v-svip, v-lvl, v-medal, v-rank, v-rec, v-cp, v-ex, v-following, v-vis, v-inv, v-mod, v-acc, v-set, v-lang, v-help; onboarding `#vxob`; floating `#room-mini` |
| Embedded room | `<script type="text/plain" id="room-src">` (~2.9 MB incl. SVGA/Ludo/level-art blobs), rendered in an iframe on a 1080x2400 scaled canvas; ~190 functions, ~200 ids |
| Outer state | localStorage: `vr_state_v2` (room), `vl_gifts`, `pingpongProfilePhoto`, `pingpong_open_room_v1`; profile/wallet object `PP` (ppLoad/ppSave) |
| Backend wiring | None (no `/api`, no Socket.IO). Only external call: YouTube oEmbed |

## B. Features (outer app)
| # | Feature | Where | Today | Needs |
|---|---|---|---|---|
| 1 | Onboarding -> profile -> ID creation -> Home | `#vxob`, script "VoxLiva onboarding" | DEMO (localStorage `PP`) | NEW auth + profile API (REUSE security/otpService, userAuth, refreshTokens, firebaseAuth) CFG: Firebase/SMS |
| 2 | Profile (own/other), edit, photo | v-me, v-prof, v-user | DEMO | NEW profile API, upload (REUSE storage/uploadValidation, objectStorage) |
| 3 | Search rooms/users by ID or name, follow | v-search | DEMO ("data = this device") | NEW search API, follow API |
| 4 | Following / visitors | v-following, v-vis | DEMO | NEW follows, visits tables |
| 5 | Home / Popular room list, "my room" | v-home | DEMO | NEW room list API |
| 6 | Messages / inbox / DM | v-msg | DEMO | NEW messages API + socket, history |
| 7 | Wallet: diamonds, beans, bean->diamond exchange table (EX), records | v-wallet, v-ex, v-rec | DEMO client-side | NEW server ledger (atomic), exchange API |
| 8 | SVIP / privileges / inventory | v-svip, v-inv | DEMO | NEW (REUSE svip.js logic review) |
| 9 | Level / medals / ranking | v-lvl, v-medal, v-rank | DEMO (ppLvCalc, rank badges) | NEW level/xp + ranking queries |
| 10 | CP / relationships | v-cp | DEMO | NEW (REUSE friendshipCp.js review) |
| 11 | Account, moderation, settings, language, help | v-acc, v-mod, v-set, v-lang, v-help | DEMO | NEW settings API; account delete (REUSE docs/account-deletion) |
| 12 | Mini-room (floating) | #room-mini | UI only | socket room state |

## C. Features (room, embedded)
| # | Feature | Function names | Today | Needs |
|---|---|---|---|---|
| 1 | 8 seats, lock/mute, take/leave, invite guest, seat menu | renderSeats, takeSeat, leaveSeat, inviteGuest, seatMenu | DEMO (inviteGuest picks random fake NAMES) | NEW seat state (REUSE seatAdjacency, roomState); remove fake users |
| 2 | Room header/host/announcement/theme/photo/badge settings | renderHeader, settingsSheet, themeSheet | DEMO | NEW room settings API |
| 3 | Room chat | addMsg, sendText | local only | NEW socket chat + persistence |
| 4 | Members list/profile card/follow/DM | members, membersSheet, profileCard, openProfile, openUserChat, sendDm | DEMO | socket presence + profile API |
| 5 | Gifts (tabs Gifts/Customized/Lucky/CP/SVIP), qty, target, animation | giftSheet, giftTile, gaPlay, fly | DEMO (client deducts `S.coins`) | NEW atomic gift transaction + idempotency key |
| 6 | Contribution/room ranking, user ranking | rkB, rcG, openRank, rankData | DEMO | NEW ranking queries |
| 7 | Lucky Bag | lbSend, lbShares (Math.random) | DEMO | server-side split (random on server) |
| 8 | PK battle | pkStart, pkTick, pkAdd, pkEnd | DEMO | NEW server timer/state |
| 9 | Rocket game (rk*) | rkLaunch, rkGift, rkWinners | DEMO (winner via Math.random) | server-authoritative (REUSE games/rocketCrash.js review) |
| 10 | Teen Patti | openTP, closeTP (TP_B64 iframe) | client only | REUSE games/teenPattiServer.js review |
| 11 | Level Up Racing (10💎 bet) | gameSheet | DEMO (client RNG, client wallet) | server-side bet/payout |
| 12 | Red packet (daily) | envSheet | DEMO (Math.random, local day check) | server daily claim |
| 13 | Ludo | openLudo (LUDO_B64) | client only embedded game | decide: keep client game; wallet stakes (if any) via server |
| 14 | GB game | openGB | client only | identify game, same rule |
| 15 | Music player | musLoad, musPlay, openMusic | local files / IndexedDB | permission by role; sync via socket |
| 16 | Video (YouTube) | vid* | oEmbed only | room sync via socket (REUSE yt-* events) |
| 17 | Frame store / inventory | storeOpen, frameById | DEMO | NEW inventory + purchase via ledger |
| 18 | Mail / customer service | mailSheet, CS | DEMO | NEW support inbox (REUSE ai-customer-service decision pending) |
| 19 | Voice (mic, speaking ring) | vadInit, iTalk | local VAD only | REAL voice: LiveKit/Agora token + TURN (CFG) |
| 20 | Leave/close/minimize room | ppDoLeave | local | room lifecycle + recovery (REUSE room-recovery, voice-reconnect) |
| 21 | Fake data to remove | NAMES, COLS, rc.sort random, hardcoded members | DEMO | all removed/replaced by server data |

## D. Open items to confirm while implementing
- Exact gift catalog source (HTML `GIFTS` array vs admin-managed) -> will seed `gifts_catalog` from HTML values.
- Bean/diamond exchange rates: HTML table EX (1000 beans -> 330 diamonds etc.) is the source of truth.
- GB game identity and any stakes in Ludo/TeenPatti.
