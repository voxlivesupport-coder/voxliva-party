# Security

Implemented and unit-tested (in-memory): scrypt passwords; HS256 access tokens; refresh-token rotation with reuse detection (a reused token revokes all sessions); rate limits on auth, DM, money routes; per-event authorization on sockets;
server-side prices/balances/RNG; idempotency keys on every money action; DB CHECK constraints against negative balances; secure headers (nosniff, frame, referrer, permissions-policy, HSTS in production); CORS allowlist (no wildcard);
JSON body limit 100 KB; upload validation (type, size) with generated file names; peers' text is escaped in the client and never treated as an image.
SQL uses parameters everywhere; the only interpolated identifiers (`diamonds`/`beans`) are whitelisted.
Not done / to review before launch: CSRF is not needed for Bearer tokens but tokens live in browser storage (XSS = token theft) — keep the page free of third-party scripts;
no Content-Security-Policy header (the original HTML relies on inline scripts); no automated dependency audit (`npm audit` could not run offline); no external penetration test.
Secrets: only environment variables; none are in the source.
