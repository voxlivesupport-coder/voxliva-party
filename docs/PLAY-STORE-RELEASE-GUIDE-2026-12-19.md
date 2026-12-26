# VoxLiva — Google Play release guide

This guide is a release gate, not a claim of Play approval. Complete each item with evidence before submitting.

## Confirmed in this source package
- Support contact in the app: `VoxLivesupport@gmail.com`.
- Static Privacy Policy page: `public/privacy-policy.html`.
- External account-deletion request page: `public/delete-account.html` (email request path; deletion fulfilment is a human operational process unless a verified backend deletion workflow is later implemented).
- Android wrapper currently uses Capacitor 6.1.0. This maps to Android target API 34 and is not suitable for new-app/update submission under the 2026 API 36 requirement.
- Capacitor's official compatibility matrix maps Capacitor 8 to API 36 and Capacitor 9 to API 37. A major-version migration must be built and device-tested; do not simply override targetSdk on Capacitor 6.
- `android-app/capacitor.config.json` still contains `https://YOUR-DOMAIN-HERE`.
- No generated Android Gradle project, wrapper, release keystore, Firebase config, or signed AAB is included in this source ZIP.

## One-command local source gate

From the project root:

```bash
npm run check && npm test && npm run build && npm run release:preflight
```

The preflight is intentionally expected to fail until the public domain, Capacitor migration, lockfile and Android build setup are completed. It does not modify data or secrets.

## Required owner-provided release inputs
1. A domain controlled by the VoxLiva publisher, with DNS access and valid HTTPS. Do not reuse another product's domain unless VoxLiva is intentionally hosted there and the publisher controls it.
2. Production HTTPS origin for the API and web pages. Publish `/privacy-policy.html` and `/delete-account.html` on that origin.
3. Production Firebase project configuration matching Android application ID `com.voxliva.app`; `google-services.json` and server service-account credentials must be supplied securely through CI secrets, never committed.
4. Production PostgreSQL, Redis, LiveKit and FCM configuration, with backups and restore drill.
5. Android release keystore and passwords, stored only as protected CI secrets. Preserve the same signing identity for updates.
6. Play Console access and completed App content, Data safety, content rating, target audience, ads declaration, app access/reviewer instructions and store listing.

## Mandatory Android work
- Migrate the Capacitor 6 wrapper and all Capacitor plugins together to a supported major version that targets API 36 or higher. Capacitor 8 is the API 36 line; Capacitor 9 targets API 37. Follow the selected major's official migration guide and resolve plugin compatibility before release.
- Generate Android project, run `cap sync`, confirm manifest permissions, app ID, versionCode/versionName, network security and Firebase config.
- Build a signed Android App Bundle (`bundleRelease`), verify signature and upload to Play Console internal testing.
- Test install/update, Google sign-in, microphone permission, voice join/reconnect/background behaviour, notifications, logout, support and account deletion on physical devices.

## Account deletion operations
The external page starts a request by email. The publisher must monitor the mailbox, verify account ownership proportionately, delete the account and associated personal data across the primary DB, uploads, push tokens, auth provider and service providers where applicable, retain only legally justified records, and confirm completion. Keep an auditable request log without retaining unnecessary sensitive data. Do not claim deletion is automated or immediate.

## Data Safety and privacy accuracy
The Privacy Policy and Play Console Data safety declarations must reflect the exact production app, SDKs, permissions, backend, logs, analytics, push, voice/media, payment evidence, retention and sharing. Review all third-party SDK disclosures. The publisher, not this source audit, must confirm the actual data flows and submit truthful answers.

## Release gate
A release is NOT READY until all preflight blockers are resolved, CI builds a signed AAB, automated and device tests pass, production integrations are verified, the deletion operation is proven end-to-end, and Play Console declarations match actual behaviour. Google Play review approval cannot be guaranteed by source changes.
