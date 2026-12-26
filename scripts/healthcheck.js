'use strict';
// Usage: node scripts/healthcheck.js [baseUrl]   (exit 0 = healthy and ready)
const base = (process.argv[2] || process.env.HEALTH_URL || 'http://127.0.0.1:' + (process.env.PORT || 3000)).replace(/\/$/, '');
const http = base.startsWith('https') ? require('https') : require('http');
function get(p) { return new Promise((res, rej) => { http.get(base + p, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej).setTimeout(5000, function () { this.destroy(new Error('timeout')); }); }); }
(async () => {
  try {
    const h = await get('/health'); const r = await get('/ready');
    console.log('/health', h.status, h.body); console.log('/ready ', r.status, r.body);
    process.exit(h.status === 200 && r.status === 200 ? 0 : 1);
  } catch (e) { console.error('healthcheck failed:', e.message); process.exit(1); }
})();
