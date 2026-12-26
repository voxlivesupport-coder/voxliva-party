# Termux (Android) install and Android testing

```bash
pkg update -y && pkg install -y nodejs-lts git unzip
unzip VoxLiva-PRODUCTION-READY.zip && cd VoxLiva-Production
bash scripts/termux-install.sh      # installs deps, creates .env with a fresh JWT_SECRET
nano .env                           # set DATABASE_URL (managed Postgres recommended) and DATABASE_SSL=true
npm run migrate && npm start
```
Open `http://localhost:3000` in Chrome on the same phone. From another device use the phone's LAN IP and add that origin to `CORS_ORIGINS`.
Check: `npm run healthcheck`.
Dependencies are pure JavaScript (scrypt, own JWT) so there are no native builds on ARM64. `livekit-client`, `ioredis`, `firebase-admin` are JS too.
OTP over this phone's SIM: `pkg install termux-api`, install the Termux:API app, grant SMS permission, `SMS_PROVIDER=termux`.
Keep the phone awake: `termux-wake-lock`. Microphone in the browser needs HTTPS or `localhost`.
**UNVERIFIED:** the build environment was not Android; `scripts/termux-install.sh` passed only `bash -n`.
