# Authentication setup

Access token: HS256 JWT signed with `JWT_SECRET` (15 min). Refresh token: random, only its hash is stored, rotated on use; sessions listed/revoked via the API. Passwords: scrypt. Rate limits are currently process-local. Sender identity is never taken from a request body.

Sign-in methods:

| Method | Needs | Without it |
|---|---|---|
| Google web | Firebase public web config served by `GET /api/config/firebase`, Google provider enabled, Firebase Admin credentials on server | Google login unavailable; client displays configuration error |
| Google Android | Native `@capacitor-firebase/authentication` plugin, `google-services.json`, package/SHA fingerprints registered, same Firebase Admin credentials | Native Google login unavailable |
| Password (ID/mobile + password) | Existing account credentials | — |
| SMS OTP | `SMS_PROVIDER=termux` (this phone's SIM via termux-api) or `http` + `SMS_GATEWAY_URL/TOKEN` | OTP disabled; server never fakes success |

Firebase Admin credentials are accepted through `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_SERVICE_ACCOUNT_BASE64`, `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`, or `GOOGLE_APPLICATION_CREDENTIALS`. `FIREBASE_PROJECT_ID` must match the service account and `FIREBASE_WEB_PROJECT_ID`. Public web config is read from environment variables and served by the backend; no project API key or project ID is hardcoded in the Google client.

For the full Firebase Console and Android SHA-1/SHA-256 setup, follow [`FIREBASE-GOOGLE-SETUP.md`](FIREBASE-GOOGLE-SETUP.md). The backend verifies ID tokens with revocation checking, explicit audience/issuer checks and a Google provider check. Identity is the Firebase UID. An unverified email does not block sign-in, but it is never stored, matched or used for linking. It links a verified email to an existing account only when that email is not bound to another Firebase UID, rejects duplicate identity conflicts, blocks banned users and writes successful login activity to `audit_log`.

**Verification:** mocked Firebase Admin tests pass. Real Firebase project configuration, native Google account picker, SHA fingerprints and real-device login are `IMPLEMENTED, NOT VERIFIED`.

Room IDs: new room public IDs are the owner's VoxLiva public user ID. Existing room IDs are not rewritten. Device accounts are still enabled by default; production policy should disable them after the owner confirms OTP/Google account recovery works.
Admin: register the account, then put its public ID in `ADMIN_PUBLIC_IDS`.

## Customer service account

Register a normal account for your support team, put its public ID in `SUPPORT_PUBLIC_ID`, then log in as that account to answer. The room's *Customer service* row opens a private chat with it (server-backed DMs). Without `SUPPORT_PUBLIC_ID` the row shows "Customer service is not available yet". Do not turn on *Avoid Disturbing* on this account.
