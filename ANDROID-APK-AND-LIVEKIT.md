# VoxLiva — Android builds and LiveKit

## Android builds
`.github/workflows/android-build.yml` builds independent debug APK, signed release APK, and signed release AAB jobs on manual dispatch or a `v*` tag. The workflow uses Java 17, Android API 36, and the repository secrets for staging, Firebase, and release signing. The generated Capacitor Android project and signing files are temporary and are not committed or uploaded.

The workflow publishes `voxliva-debug-apk`, `voxliva-release-apk`, and `voxliva-release-aab`. A release build reports the signing certificate's SHA-1/SHA-256 fingerprints in the run summary; register them in Firebase Console for the Android app `com.voxliva.app` if they are not already configured.

For a local debug build, use JDK 17, Android SDK API 36, `APP_SERVER_URL=https://voxliva-staging-app-staging.up.railway.app`, and (for native Firebase login) the base64-encoded Firebase Android config in `GOOGLE_SERVICES_JSON_B64`. Then run `bash android-app/build-apk.sh`. The preparation script verifies the package ID, includes the Capacitor Firebase Authentication plugin, and preserves the Android icons and voice permissions.

The web app remains installable ("Add to Home screen") with the VoxLiva icon (`public/manifest.webmanifest`, `public/icons/*`). Android requires the configured HTTPS server to be reachable over WiFi or mobile data.

## LiveKit (real voice)
1. Create a project at cloud.livekit.io (free tier) — or self-host.
2. Copy `.env.example` to `.env`, fill `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
3. `npm install` (vendors the LiveKit browser SDK), restart. `/ready` shows `features.voice: true`.
4. Without keys, rooms still work with the built-in WebRTC mesh voice (small rooms only).
Not verified against a real LiveKit server in this session.
