# VoxLiva

Voice-room app: the original **VoxLiva-Clean-Fixed.html** UI (unchanged markup/CSS) connected to a real backend
(Express + Socket.IO + PostgreSQL, LiveKit voice). Wallet, gifts, games and rewards are server-authoritative.

> **Status: NOT yet "production-ready".** Everything was unit/e2e-tested only against in-memory stores and mocks
> (the build environment had no network, PostgreSQL, Redis, LiveKit, SMS or Firebase). See `PROJECT_STATUS.md`,
> `docs/TEST-RESULTS.md`, `docs/KNOWN-LIMITATIONS.md` and `docs/PRODUCTION-CHECKLIST.md` before launching.

## Quick start (any machine with Node >= 20 and a PostgreSQL URL)
```bash
npm install
cp .env.example .env          # set DATABASE_URL and JWT_SECRET (node scripts/gen-secret.js)
npm run migrate
npm start                     # http://localhost:3000
npm run healthcheck
```
Android Termux: `bash scripts/termux-install.sh` (see `docs/TERMUX.md`). Railway: `docs/DEPLOYMENT.md`.


## Neon PostgreSQL setup

This project uses the standard `pg` (node-postgres) driver from its Express/Node server.
It does not need a Neon-specific runtime SDK. Hosted PostgreSQL URLs automatically enable
TLS; `DATABASE_SSL=true|false` can explicitly override that behavior.

From the project root, after installing Node.js 20+ and npm dependencies:

```bash
npm install
npm i -g neon@latest
# If global install is unavailable on Termux, use npx neon@latest for each neon command.
neon login
neon init -y --agent codex --org-id org-ancient-mountain-89167255 --project-id lucky-violet-70827928 --branch production --services postgres
neon deploy
```

If the CLI opens a browser, finish Neon sign-in there and return to the terminal. If sign-in
times out, run `neon login` again and retry. The CLI should populate `.env.local`, or `.env`
when that file already exists. This app loads `.env` by default; if the CLI writes `.env.local`,
copy the generated `DATABASE_URL` (and any other required variables) into `.env` or update
the dotenv loading configuration before starting the app. Never commit either env file.

Neon project console: https://console.neon.tech/app/projects/lucky-violet-70827928/

Then ensure `.env` contains:
- `DATABASE_URL` = the Neon PostgreSQL connection string (prefer the pooled URL for serverless/many short-lived connections)
- `JWT_SECRET` = a random secret of at least 32 characters (`node scripts/gen-secret.js`)
- `DATABASE_SSL` may be omitted; remote PostgreSQL automatically uses TLS.

Run:

```bash
npm run build
npm run migrate
npm start
npm run healthcheck
npm run doctor
```

`npm run doctor` checks a real database connection and runs read-only/rolled-back SQL checks.
The real PostgreSQL integration suite requires a separate test database whose name contains
`test`; never point it at production data. `npm run test:integration` is destructive only if
`VOX_TEST_RESET=1` is explicitly set, so do not set that variable on production.

## Commands
| Command | What it does |
|---|---|
| `npm test` | unit tests (in-memory stores) |
| `npm run test:e2e` | browser tests of the patched page (needs Playwright; mock API) |
| `npm run test:integration` | real PostgreSQL test (needs `VOX_TEST_DATABASE_URL`, db name must contain "test") |
| `npm run build:frontend` | rebuilds `public/index.html` from `source/VoxLiva-Clean-Fixed.html` + `frontend/*Patches.js` |
| `npm run verify:ui` | proves markup/CSS of the built page equals the original |
| `npm run migrate` | applies `database/migrations/*.sql` |
| `npm run reconcile:wallet` | read-only comparison of every wallet balance against ledger sums (requires DATABASE_URL) |

## Layout
`source/` HTML baseline (including intentional embedded room styling updates) · `frontend/` JS-only patches applied at build · `public/` built app + client bridges
(`js/vox-api.js`, `js/vox-room.js`, `js/vox-voice.js`, `js/vox-home.js`) · `server/` API, sockets, services, games · `database/migrations/` ·
`tests/` · `scripts/` · `docs/`.

## Admin Control Panel

Open `/admin.html` after setting `ADMIN_PUBLIC_IDS` for a registered account and applying migrations. See [docs/ADMIN-PANEL.md](docs/ADMIN-PANEL.md) for the real API modules and remaining integration work.

## Documentation index
ARCHITECTURE · FEATURE-INVENTORY · MODULES-TAKEN · MODULES-EXCLUDED · API · SOCKET-EVENTS · DATABASE · AUTH-SETUP (Firebase, SMS) ·
VOICE-SETUP · REDIS-POSTGRES-SETUP · ENVIRONMENT · TERMUX · DEPLOYMENT (Railway, backup/restore, rollback) · SECURITY ·
TROUBLESHOOTING · GAMES · TEST-RESULTS · KNOWN-LIMITATIONS · CHANGELOG-2026-11-16 · PRODUCTION-CHECKLIST — all in `docs/`.

## RBAC (added 2026-12-18)
See SECURITY-AUDIT.md addendum. Apply migration 906 (`npm run migrate`). Assign roles with POST /api/admin/staff/:publicId/role {role, reason} as Super Admin.

## Support, privacy and account deletion (2026-12-19)
- Support: `VoxLivesupport@gmail.com` (Contact Us, Customer Service, Help / My Feedback).
- Public privacy policy page: `/privacy-policy.html`.
- Public account-deletion request page: `/delete-account.html`.
- In-app path: Account → Delete Account.
- Before Play Console submission, deploy these pages on the production HTTPS domain, enter the exact URLs in Play Console, and complete the operational account-deletion process. See `PLAY-STORE-RELEASE-READINESS-2026-12-19.md`.
