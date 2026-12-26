#!/data/data/com.termux/files/usr/bin/bash
# VoxLiva — Termux installer. Run from the project folder:  bash scripts/termux-install.sh
set -e
echo "[1/5] Installing Node.js LTS and tools"
pkg update -y
pkg install -y nodejs-lts git unzip
node -v; npm -v
echo "[2/5] Installing dependencies (optional native packages are skipped if they fail)"
npm install --omit=dev
echo "[3/5] Creating .env"
if [ ! -f .env ]; then
  cp .env.example .env
  SECRET=$(node scripts/gen-secret.js)
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$SECRET|" .env
  echo "Created .env with a fresh JWT_SECRET."
else
  echo ".env already exists — left unchanged."
fi
echo "[4/5] Checking DATABASE_URL"
if ! grep -Eq '^DATABASE_URL=postgres(ql)?://' .env; then
  echo
  echo ">>> Edit .env and set DATABASE_URL to a PostgreSQL database."
  echo "    Easiest on a phone: a free managed Postgres (Neon / Supabase / Railway) -> paste its connection string, set DATABASE_SSL=true."
  echo "    Then run:  npm run migrate && npm start"
  exit 0
fi
echo "[5/5] Running migrations"
npm run migrate
echo
echo "Done. Start with:  npm start     (then open http://localhost:3000 in Chrome on this phone)"
echo "Health check:       npm run healthcheck"
