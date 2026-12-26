# 2026-12-18 — Bigger seat frames, Teen Patti full fit, app icon, admin cleanup

1. **Seat frames bigger (like the reference app).** The photo is no longer shrunk to a fixed 120px. `VoxFrame.seatPhoto(frameId)` gives each frame its own photo size: ring frames get an outer size of at least 204px with the photo filling the ring; very large decorative frames (Golden Fire Swirl) are capped at 270px outer so neighbouring seats do not collide. Applied to other users' seats (vox-frame.js, CSS var `--vxk`) and to your own seat (`seatSizePatches.js`).
2. **Teen Patti shows completely.** Root cause: the game's flex layout shrank its own children inside the 473px room panel, hiding the Boot Amount buttons and cutting the pots. Children no longer shrink, the game is top-aligned, and an auto-fit scales the whole game (header to chip bar) to the panel height at any screen size.
3. **App icon.** Your VoxLiva icon cut into web icons (`public/icons`, `manifest.webmanifest`, favicon, apple-touch) and Android mipmaps (`android-icons/res`: launcher, round, adaptive).
4. **Admin panel.** Removed every module that had no backend (ID Ban, DP Ban, Device Ban, Login, Country, IP, Moderation, PK, Teen Patti, Lucky Packet, Invite, User History, Reports, App/API/Server settings, Transaction History duplicate) and fake sub-tabs. Kept: Frames, Vehicles, Users (ban / DP ban / mute actions live here), Rooms, SBIP, Family, Seller (unchanged), Gifts, Wallet, Weekly Salary, Activity Logs, Push Notifications.
5. **LiveKit.** `.env.example` + `ANDROID-APK-AND-LIVEKIT.md` (existing LiveKit support, now documented with a ready env template).
6. Tests: 480 pass (4 new in `tests/seatFrameTpFit.test.js`; 2 old assertions updated for the new seat-frame code).

**Not verified (no browser/phone/Postgres/Android SDK here):** real on-screen frame size and Teen Patti fit on your phone, LiveKit audio, and the APK itself (NOT built — see ANDROID-APK-AND-LIVEKIT.md).

## Phase 1 of the master production plan (same day)
- Racing economy: payouts 150/50/20 (210% return) -> 70/20/10 (95% return, EV documented in code + test). Override with `config.racingPayouts`.
- Signup bonus: default stays 50,000,000 Diamonds, but the hidden hard floor (`Math.max(50000000, …)`) is removed, so `SIGNUP_DIAMONDS` can really lower it.
- Added `.github/workflows/android-build.yml` (debug APK; needs secret `APP_SERVER_URL`). Not run here.
