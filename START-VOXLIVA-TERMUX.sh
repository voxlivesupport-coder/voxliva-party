#!/data/data/com.termux/files/usr/bin/bash
# Safe VoxLiva launcher for Termux. Preserves the existing .env and PostgreSQL data.
set -Eeuo pipefail
cd "$(dirname "$0")"
ROOT="$PWD"
PGDATA="${PGDATA:-$PREFIX/var/lib/postgresql}"

echo "===== VOXLIVA TERMUX START ====="
command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js is missing. Run: pkg install nodejs-lts"; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "ERROR: npm is missing."; exit 1; }
node -e "if(Number(process.versions.node.split('.')[0])<20)process.exit(1)" || { echo "ERROR: Node.js 20+ is required."; exit 1; }
[ -f .env ] || { echo "ERROR: .env not found. I will not create or overwrite your database credentials."; exit 1; }
[ -d node_modules ] || { echo "Installing dependencies..."; npm install; }

# Load only the values needed for safe preflight checks. Never print secrets.
node - <<'NODE'
require('dotenv').config({ override: true });
const fs = require('fs');
const p = process.env.FIREBASE_PROJECT_ID || '';
const b = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '';
const j = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
if (!b && !j) { console.error('ERROR: Firebase service account is not configured in .env'); process.exit(2); }
let sa;
try { sa = JSON.parse(b ? Buffer.from(b, 'base64').toString('utf8') : j); }
catch (_) { console.error('ERROR: Firebase service-account JSON is invalid.'); process.exit(3); }
if (!sa.project_id || (p && p !== sa.project_id)) { console.error('ERROR: FIREBASE_PROJECT_ID does not match the service-account project.'); process.exit(4); }
if (sa.project_id !== 'voxlive-204c3') { console.error('ERROR: This VoxLiva frontend is configured for Firebase project voxlive-204c3.'); process.exit(5); }
if (!process.env.DATABASE_URL) { console.error('ERROR: DATABASE_URL is missing in .env'); process.exit(6); }
console.log('PASS: Firebase service-account JSON and project match (secret hidden).');
console.log('PASS: DATABASE_URL is configured (value hidden).');
NODE

# If DATABASE_URL points to local PostgreSQL, start the existing cluster only.
# Never run initdb, dropdb, reset, or delete database files.
DB_HOST="$(node -e "require('dotenv').config();try{process.stdout.write(new URL(process.env.DATABASE_URL).hostname)}catch(e){process.exit(1)}")"
DB_PORT="$(node -e "require('dotenv').config();try{process.stdout.write(new URL(process.env.DATABASE_URL).port||'5432')}catch(e){process.exit(1)}")"
if [[ "$DB_HOST" == "localhost" || "$DB_HOST" == "127.0.0.1" || "$DB_HOST" == "::1" ]]; then
  if command -v pg_isready >/dev/null 2>&1 && ! pg_isready -h "$DB_HOST" -p "$DB_PORT" >/dev/null 2>&1; then
    if [ -f "$PGDATA/PG_VERSION" ] && command -v pg_ctl >/dev/null 2>&1; then
      echo "Starting existing PostgreSQL data directory..."
      pg_ctl -D "$PGDATA" -l "$PGDATA/server.log" start
    else
      echo "ERROR: Local PostgreSQL is not ready and no initialized data directory was found at $PGDATA."
      echo "No database was initialized, reset, or deleted. Check your existing PostgreSQL setup."
      exit 7
    fi
  fi
fi

# Verify Firebase Admin SDK can reach Firebase Auth before starting the web server.
node - <<'NODE'
require('dotenv').config({ override: true });
const admin = require('firebase-admin');
(async () => {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64
    ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8')
    : process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const sa = JSON.parse(raw);
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa) });
  await admin.auth().listUsers(1);
  console.log('PASS: Firebase Authentication API reachable.');
  await admin.app().delete();
})().catch(e => { console.error('ERROR: Firebase Auth connection failed:', e.message); process.exit(8); });
NODE

npm run check
npm run migrate

# Admin Panel login (/admin.html): creates/repairs the admin account from ADMIN_SEED_ID / ADMIN_SEED_PASSWORD in .env (defaults to the owner's test login). Never deletes data.
node scripts/seed-admin.js || echo "WARNING: admin seed failed - see message above (the app still starts)."

# Avoid launching a second copy on the same port.
PORT_VALUE="$(node -e "require('dotenv').config();process.stdout.write(String(process.env.PORT||3000))")"
node - "$PORT_VALUE" <<'NODE'
const net = require('net');
const port = Number(process.argv[2]);
const s = net.createServer();
s.once('error', e => { if (e.code === 'EADDRINUSE') { console.error('ERROR: Port ' + port + ' is already in use. Stop the existing VoxLiva server first (Ctrl+C in its terminal).'); process.exit(9); } throw e; });
s.listen(port, '0.0.0.0', () => s.close());
NODE

echo "===== ALL CHECKS PASSED — STARTING VOXLIVA ====="
exec npm start
