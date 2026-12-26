# Test report 2026-12-05e (all numbers from actual runs in this build)
| Suite | Result |
|---|---|
| `node scripts/build-frontend.js` | built, 133 patches |
| `node scripts/check-syntax.js` | Syntax OK |
| `node --test tests/*.test.js` | 308 tests, 308 pass, 0 fail |
| `tests/e2e/frame-seat-geometry.e2e.js` (Chromium, 360px + 390px), stub = layout-sized canvas | 34 checks, 0 failed |
| same, `SVGA_STUB_MODE=rect` (stub that double-scales like the owner-seat bug on the phone) | 34 checks, 0 failed (with the self-correction disabled this mode FAILS 4 checks: art/box = 0.25-0.27, proving the test detects the bug) |
| `tests/e2e/frame-render.e2e.js` | 12 checks passed |
| `tests/e2e/startup.e2e.js` | 15/15 |
| `tests/e2e/bridge.e2e.js` | 40/40 |
| `tests/e2e/room.e2e.js` | 41/46 — the same 5 fail on the originally uploaded ZIP (lucky bag, 3 store click-through tests, LiveKit mic). Not caused by this change; not investigated further. |

## Limits (not run)
- The real SVGA web player (`svgaplayerweb`) is not installed here and there is no network: browser tests use a stub player that paints
  frame 0 of the real asset (decoded and composited from the .svga) into the mount. Geometry is real; live animation was not verified here.
- No PostgreSQL / Express (`node_modules` absent): `npm run test:integration` and the full-server paths were NOT run.
- Verification on a real Android phone is still required.
