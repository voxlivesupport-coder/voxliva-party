# 2026-12-14 - Firebase project switched to voxlive-204c3
- Replaced the old web config (project `voxliva`) with `voxlive-204c3` in frontend/googleSignInPatches.js (source) and public/index.html (rebuilt with `npm run build:frontend`).
- server/auth/firebase.js now logs a clear warning if the service-account key belongs to a different project than the web app.
- .env.example: added FIREBASE_PROJECT_ID.
- REQUIRED by you: put a service-account key from voxlive-204c3 in FIREBASE_SERVICE_ACCOUNT_BASE64, enable Google sign-in, add your domain to Authorized domains.
- Known, pre-existing (not caused by this change): 6 vehicle .svga files missing from public/assets/vehicles (tests/vehicles.test.js #358 fails);
  `npm run verify:ui` reports markup differs from source/ (later intentional markup edits).
