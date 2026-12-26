# Neon setup status — VoxLiva

Project requested:
- Organization: `org-ancient-mountain-89167255`
- Project: `lucky-violet-70827928`
- Branch: `production`
- Service: PostgreSQL

## Completed in this source archive
- PostgreSQL driver confirmed: `pg` / node-postgres (appropriate for this Express + Node server).
- Remote PostgreSQL URLs automatically enable TLS unless `DATABASE_SSL` explicitly overrides it.
- TLS certificate verification is enabled.
- Configuration loads `.env`, or `.env.local` when `.env` is absent.
- Added `npm run build`.
- Added Neon CLI setup instructions to README.

## Verified locally
- `npm run build`: PASS
- `npm test`: 327/327 PASS
- Remote/local TLS inference checks: PASS

## Not completed from this environment
This workspace has no access to the user's Termux shell or Neon CLI authentication session.
Therefore it has NOT run `neon login`, `neon init`, `neon deploy`, database migrations against the hosted Neon project,
or real PostgreSQL end-to-end tests. No claim is made that the project is linked or deployed.

Run from this project root in Termux after extracting the archive:
```bash
npm install
npm i -g neon@latest
neon login
neon init -y --agent codex --org-id org-ancient-mountain-89167255 --project-id lucky-violet-70827928 --branch production --services postgres
neon deploy
npm run build
npm run migrate
npm start
```

If global installation fails, use `npx -y neon@latest` in place of `neon` for each CLI command.
Finish any browser sign-in. If it times out, run `neon login` again and retry.

After `neon deploy`, verify `.env` or `.env.local` contains the Neon `DATABASE_URL` without printing it.
Set a random `JWT_SECRET` of at least 32 characters. Then run:
```bash
npm run doctor
npm run healthcheck
```
The doctor and readiness checks require a live Neon connection. For the dedicated REAL PostgreSQL integration suite,
use a separate database with `test` in its database name; do not run it against production.
