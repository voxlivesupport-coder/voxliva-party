# Firebase Google Login setup (web + Android)

## Server environment

Set the same Firebase project ID for Admin and Web config:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_SERVICE_ACCOUNT_BASE64` (Admin SDK credentials; keep secret)
- `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_STORAGE_BUCKET`, `FIREBASE_WEB_MESSAGING_SENDER_ID`, `FIREBASE_WEB_APP_ID` (public web app config)

The web config is served from `GET /api/config/firebase` with `Cache-Control: no-store`; it is not embedded in the HTML. The server refuses mismatched Admin/Web project IDs. Firebase ID tokens are verified by firebase-admin with revocation checking and explicit `aud`/`iss`, Google provider checks. An unverified email does not block sign-in (the account is keyed by Firebase UID), but it is never stored or used for linking.

## Firebase Console clicks

1. Open Firebase Console → select the VoxLiva project → Authentication → Sign-in method → Google → Enable → Save.
2. Authentication → Settings → Authorized domains → add the exact production web domain (and any staging domain you actually use).
3. Project settings → General → Your apps → Add app → Android.
4. Android package name must be `com.voxliva.app`.
5. Add SHA-1 and SHA-256 fingerprints for the debug keystore AND release keystore. For Play distribution, also add the Play App Signing certificate fingerprints from Play Console → App integrity.
6. Download the updated `google-services.json` and place it at `android-app/android/app/google-services.json` (or pass it to CI as `GOOGLE_SERVICES_JSON_B64`).
7. Project settings → General → Web app → copy the web config values into the server environment variables above.
8. Authentication → Settings → Authorized domains → add the web host; Google OAuth consent screen must be configured in Google Cloud Console for the app's publication state.
9. In Google Cloud Console → APIs & Services → Credentials, confirm the Web client ID exists. The native Firebase plugin uses the Android OAuth client generated from the package name + SHA fingerprints; do not put client secrets in the app.

## Android native Google Sign-In

The Android wrapper uses `@capacitor-firebase/authentication` 6.3.1 for Capacitor 6. The Google provider is enabled in `android-app/capacitor.config.json`; the build script enables `rgcfaIncludeGoogle` in generated `variables.gradle`. The native account picker returns a Firebase ID token which is sent to the same `POST /api/auth/firebase` endpoint as web sign-in. A WebView popup is not used on native Android.

Install/sync on a machine with network access and Android SDK:

```bash
cd android-app
npm install
npx cap add android   # only if android/ does not exist
npx cap sync android
```

Place `google-services.json` in `android/app/`, then build. `google-services.json` contains app configuration, not the Admin service-account private key. Never include the Admin service-account JSON in the Android app.

## Account safety

A verified Google email already stored on a VoxLiva account is linked to the Google UID instead of creating a duplicate. An email already linked to a different Firebase UID is rejected. Banned/suspended users cannot receive a VoxLiva session. Successful Google login is recorded in `audit_log`.

## Verification labels

Mocked Admin SDK tests verify project binding, token revocation checks, Google provider, unverified-email handling, verified-email linking, duplicate UID rejection and banned-user rejection. This does not verify the owner's Firebase project or native Android account picker. Those remain **IMPLEMENTED, NOT VERIFIED** until configured and run on a real device.
