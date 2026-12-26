# VoxLiva — app icon, APK and LiveKit (2026-12-18)

## APK (read this first)
**An APK was NOT built here.** Building an APK needs the Android SDK + Gradle + internet; none of these exist in the sandbox (and Termux cannot run the Android build tools). What is included:
- `android-icons/res/` — your VoxLiva cat icon already cut for every density (mdpi → xxxhdpi), plus round + adaptive icon XML. `play-store-icon-512.png` for Google Play.
- `android-app/` — Capacitor wrapper project + `build-apk.sh`. On a computer with JDK 17 + Android SDK: edit `android-app/capacitor.config.json` (`server.url` = your public HTTPS address), then run `bash android-app/build-apk.sh`. The script copies the icons, adds the microphone/internet permissions and builds `app-debug.apk`.
- Until an APK exists, the web app is already installable ("Add to Home screen") with the VoxLiva icon (`public/manifest.webmanifest`, `public/icons/*`).
- Works on WiFi and mobile data only if the server is reachable from the internet over **https://** (localhost:3000 works only on the same phone). Use a domain/tunnel (Railway, Cloudflare Tunnel, VPS).

## LiveKit (real voice)
1. Create a project at cloud.livekit.io (free tier) — or self-host.
2. Copy `.env.example` to `.env`, fill `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
3. `npm install` (vendors the LiveKit browser SDK), restart. `/ready` shows `features.voice: true`.
4. Without keys, rooms still work with the built-in WebRTC mesh voice (small rooms only).
Not verified against a real LiveKit server in this session.
