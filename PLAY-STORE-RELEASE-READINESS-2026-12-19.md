# VoxLiva — Google Play release-readiness audit (2026-12-19)

## Changes in this update
- Set the visible support contact to `VoxLivesupport@gmail.com` in Contact Us, Customer Service and Help / My Feedback.
- Added `public/delete-account.html`, an externally accessible account-deletion request page. It permits requests after uninstall using email, asks for proportionate account ownership verification, and warns users never to send passwords or OTPs.
- Added `public/privacy-policy.html` with app-specific categories of data, purposes, service-provider disclosures, permissions, retention and deletion contact.
- Added an Account → Delete Account entry that opens the external deletion page.
- Rebuilt `public/index.html` from the maintained source and frontend patches; source baseline remains the source of truth.
- No production database or live user records were accessed or modified.

## Policy basis
- Google Play requires an in-app account-deletion path and an external web resource for apps that allow account creation. The external resource may offer a customer-service email as the request path, but it must be functional, clearly identify the app and allow users to initiate deletion. The developer must delete associated user data after a verified request, subject only to disclosed legitimate retention. See https://support.google.com/googleplay/android-developer/answer/13327111
- Google Play requires a public, globally accessible, non-PDF privacy-policy webpage linked both in the app and Play Console. It must accurately describe collection, use, sharing, security, retention and deletion. See https://support.google.com/googleplay/android-developer/answer/10144311
- For new apps and app updates submitted from 31 August 2026, the target API requirement is Android 16 / API 36 or higher for standard Android apps. See https://developer.android.com/google/play/requirements/target-sdk

## Verification completed in this workspace
- `node scripts/check-syntax.js`: PASS.
- `node scripts/build-frontend.js`: PASS (218 patches applied).
- `node scripts/verify-ui.js`: PASS; original approved markup/CSS baseline remains unchanged; only expected script blocks changed.
- `npm test`: PASS — 580 tests, 0 failures (includes 3 Play Store support/deletion page tests).

## Release blockers — do not mark as production-ready yet
1. **Public domain is not configured.** `android-app/capacitor.config.json` still contains `https://YOUR-DOMAIN-HERE`. Deploy this app to a stable HTTPS domain, then enter the exact live URLs in Play Console:
   - Privacy Policy: `https://YOUR-PRODUCTION-DOMAIN/privacy-policy.html`
   - Account deletion: `https://YOUR-PRODUCTION-DOMAIN/delete-account.html`
   Both URLs must be tested from a logged-out browser and from outside the app.
2. **Account deletion is a request workflow, not an automatic destructive API.** The support mailbox must be monitored and requests must be identity-verified, completed, and recorded. Before launch, implement/approve the operational deletion runbook and ensure every relevant user-data table, uploaded media object, auth identity, device token, room membership, and third-party processor is covered. Do not claim deletion is complete merely because the request email was sent.
3. **Android release project has not been generated or built here.** `android-app/android/` is absent; no APK/AAB, signing verification, physical-device test, microphone background behaviour, audio focus, Bluetooth routing, notification deep-link, or native Google sign-in verification was performed.
4. **Target API 36 is not proven.** The Capacitor source wrapper is present but generated Gradle files are absent. Verify compileSdk/targetSdk 36+ in the generated release project and update Capacitor/Android Gradle dependencies as required before submission.
5. **Privacy/Data Safety accuracy requires deployment-owner confirmation.** Confirm actual production processors, storage regions, analytics/diagnostics, advertising SDKs (if any), microphone handling, payment evidence retention, and data-sharing before completing the Play Console Data safety form. Do not copy this policy into Play Console without confirming it matches the deployed build.
6. **Other existing release blockers remain:** no dependency lockfile / complete dependency audit; no real PostgreSQL/Redis integration run; no live Firebase/FCM/LiveKit/TURN validation; known E2E failure documented in `RELEASE-STATUS.txt`; CSP, backups/restore, abuse-reporting and moderation operational review remain incomplete.
7. **Store listing declarations remain manual:** developer identity/contact, privacy URL, deletion URL, Data Safety form, app access/reviewer credentials, content rating, target audience, ads declaration, UGC moderation standards and release signing must be completed in Play Console by the account owner.

## Important distinction
This update adds the support contact and external request pages and passes source-level tests. It does **not** certify Google Play approval, does not deploy a public domain, does not execute deletion against production data, and does not produce a signed Android App Bundle. Release status remains **NOT READY** until all blockers above are closed with evidence.
