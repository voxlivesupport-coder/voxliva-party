# Environment variables (see `.env.example`)

| Variable | Required | Meaning |
|---|---|---|
| NODE_ENV | no | `production` enables HSTS and refuses `*` CORS |
| PORT | no (3000) | HTTP port (Railway sets it) |
| PUBLIC_ORIGIN | no | public URL of the site |
| CORS_ORIGINS | prod | comma list of allowed browser origins (same-origin needs none) |
| DATABASE_URL | **yes** | PostgreSQL connection string |
| DATABASE_SSL | no | `true` for managed Postgres |
| REDIS_URL | no | Socket.IO adapter (see REDIS-POSTGRES-SETUP) |
| JWT_SECRET | **yes** | >= 32 chars; `node scripts/gen-secret.js`. Changing it logs everyone out |
| ACCESS_TOKEN_TTL_SECONDS / REFRESH_TOKEN_TTL_DAYS | no | 900 / 30 |
| AUTH_ALLOW_DEVICE_ACCOUNTS | no (true) | name-only accounts; set false in production once OTP/Firebase work |
| OTP_TTL_SECONDS / OTP_MAX_ATTEMPTS | no | 300 / 5 |
| FIREBASE_SERVICE_ACCOUNT_JSON / _BASE64 | no | Firebase Admin credentials |
| SMS_PROVIDER, SMS_GATEWAY_URL, SMS_GATEWAY_TOKEN | no | `termux` or `http` OTP delivery |
| VOICE_PROVIDER, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET | for voice | LiveKit |
| TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL, TURN_SHARED_SECRET | no | TURN credentials (static or coturn shared secret) |
| VOICE_TOKEN_TTL_SECONDS | no (300) | LiveKit token lifetime |
| STORAGE_DRIVER, UPLOAD_DIR, UPLOAD_MAX_BYTES | no | local disk uploads only |
| ADMIN_PUBLIC_IDS | no | public IDs that get role `admin` |
| RACING_DAILY_CAP | no (50) | max Level Up Racing plays per user per UTC day |
| TEENPATTI_ENABLED | no (true) | `false` on extra instances (round loops must run once) |
Never commit `.env`; it is in `.gitignore`.
