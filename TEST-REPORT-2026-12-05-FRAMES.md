# Test report (sandbox: no network, no PostgreSQL, no node_modules)

EXECUTED here
- node --test tests/*.test.js : # pass 299 / # tests 299 (memory-store service tests, static build checks)
- node tests/e2e/frame-render.e2e.js (real Chromium, mock server, STUBBED SVGA): 12 browser checks passed (SVGA playback stubbed)
- node scripts/build-frontend.js, node scripts/check-syntax.js : OK

NOT executed here (run in Termux: bash scripts/termux-start.sh, then npm run test:integration)
- Real server + PostgreSQL: purchase transaction/ledger/ownership rows, wallet lock, restart persistence, SQL of /api/store/frames/active
- Real SVGA playback (library not downloadable here) - only positioning/lifecycle verified with a stub
- Two real logged-in users, voice-room seats, Events panel, 15-day wall-clock expiry, Android Chrome rendering
