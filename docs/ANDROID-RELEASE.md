# VoxLiva Android release build

## Current state

`android-app/` is a Capacitor 6 wrapper. The generated `android/` Gradle project is intentionally not committed; CI creates it with `npx cap add android`. This repository has **not** built or installed an APK/AAB in the current environment. Status: `IMPLEMENTED, NOT VERIFIED` until GitHub Actions produces the artifact and it is installed on a real device.

## Firebase native Google login

Use package `@capacitor-firebase/authentication@6.3.1` with Capacitor 6. Add the Android app in Firebase with package `com.voxliva.app`, register SHA-1 and SHA-256 for debug/release/Play App Signing certificates, download `google-services.json`, and provide it to CI as `GOOGLE_SERVICES_JSON_B64` (base64 of the file). The plugin Google provider is configured in `android-app/capacitor.config.json`.

## Create a release keystore (keep it private)

```bash
keytool -genkeypair -v -keystore voxliva-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias voxliva
base64 -w 0 voxliva-release.jks > voxliva-release.jks.base64
```

On Windows PowerShell, use `[Convert]::ToBase64String([IO.File]::ReadAllBytes('voxliva-release.jks'))` and store the output securely. Never commit the `.jks`, its base64, or passwords.

## GitHub Actions secrets

Repository → Settings → Secrets and variables → Actions → New repository secret:

- `APP_SERVER_URL`: production HTTPS URL used by the Capacitor WebView.
- `GOOGLE_SERVICES_JSON_B64`: base64-encoded `google-services.json` (optional for debug build; required for native Firebase Google sign-in).
- `KEYSTORE_BASE64`: base64-encoded release keystore.
- `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`: exact values chosen when creating the keystore.

Run Actions → Android builds → Run workflow. The debug APK job runs tests and frontend build first. Signed release APK/AAB jobs are skipped if signing secrets are missing. Artifacts appear on the workflow run page. An artifact is not proof of installation or runtime correctness.

## SHA fingerprints

```bash
keytool -list -v -keystore voxliva-release.jks -alias voxliva
```

Also obtain the debug fingerprint from `android-app/android` after generation:

```bash
./gradlew signingReport
```

Add both SHA-1 and SHA-256 values to Firebase Project settings → Your apps → Android app. For Play-distributed builds, add the Play App Signing certificate fingerprints too.

## Play Console

Upload the signed AAB to Play Console → Testing → Internal testing first. Verify app signing, install from Play testing, Google sign-in, microphone permission, voice while screen locked, notification permission and deep links before promotion.

## Limitations

This workflow does not itself configure a production foreground audio service, audio focus, full Android background execution, notification deep links or real-device LiveKit validation. Those are separate Android engineering and device-test acceptance items; do not claim them verified from a successful Gradle build alone.
