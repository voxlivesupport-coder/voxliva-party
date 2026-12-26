#!/data/data/com.termux/files/usr/bin/bash
# Creates what a fresh Termux is missing: PostgreSQL, the `voxliva` database and a .env. NEVER overwrites an existing .env.
set -e
cd "$(dirname "$0")/.."
PGD="$PREFIX/var/lib/postgresql"
need_local_pg() { [ ! -f .env ] || grep -Eq '^DATABASE_URL=postgres(ql)?://[^/]*(@|//)(localhost|127\.0\.0\.1)' .env; }
if need_local_pg; then
  command -v pg_ctl >/dev/null 2>&1 || { echo "[boot] installing PostgreSQL"; pkg install -y postgresql; }
  [ -d "$PGD/base" ] || initdb "$PGD"
  pg_isready -q || { echo "[boot] starting PostgreSQL"; pg_ctl -D "$PGD" -l "$PGD/log.txt" start; sleep 4; }
  createdb voxliva 2>/dev/null || true
fi
if [ ! -f .env ]; then
  cp .env.example .env
  SECRET=$(node scripts/gen-secret.js)
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$SECRET|; s|^DATABASE_URL=.*|DATABASE_URL=postgres://$(whoami)@127.0.0.1:5432/voxliva|; s|^DATABASE_SSL=.*|DATABASE_SSL=false|; s|^VOICE_PROVIDER=.*|VOICE_PROVIDER=mesh|" .env
  echo "[boot] NEW .env created (fresh local database). Old accounts/diamonds are NOT in it."
fi
