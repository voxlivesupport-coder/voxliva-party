#!/data/data/com.termux/files/usr/bin/bash
# VoxLiva one-command Termux setup + start. Keeps your existing .env, database and users.
# Usage:  cd ~/voxliva_audit && bash scripts/termux-start.sh        (add SKIP_TESTS=1 to skip the test run)
set -e
cd "$(dirname "$0")/.."
echo "[1/5] Dependencies";            npm install --omit=dev --no-audit --no-fund
echo "[2/5] SVGA + Lottie players";    node scripts/vendor-svga.js; node scripts/vendor-lottie.js
[ -f .env ] || { echo "No .env found. Copy your existing .env into $(pwd) first."; exit 1; }
echo "[3/5] Migrations (safe to repeat)"; npm run migrate
echo "[4/5] Build + checks";          npm run build:frontend && npm run check
if [ -z "$SKIP_TESTS" ]; then node --test tests/*.test.js || { echo "Tests failed - fix before starting (or SKIP_TESTS=1)."; exit 1; }; fi
echo "[5/5] Starting on port 3000";   exec npm start
