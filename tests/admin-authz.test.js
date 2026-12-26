'use strict';
// Builds the real app with stand-ins for express and pg, then calls every /api/admin route's middleware chain.
// It checks the authorization wiring only; it does not exercise Express itself or PostgreSQL.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

const routes = [];
const fakeApp = () => {
  const app = { set() {}, use() {}, disable() {}, engine() {}, locals: {} };
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = (path, ...fns) => { if (fns.length) routes.push({ m, path, fns: fns.flat() }); };
  app.all = app.options = () => {};
  return app;
};
const express = () => fakeApp();
express.json = express.raw = express.urlencoded = express.static = express.text = () => (q, s, n) => n();
express.Router = fakeApp;

const user = { id: '7', public_id: '20000007', role: 'user', banned: false, display_name: 'Plain', permissions: [] };
const query = async (sql) => {
  if (/FROM refresh_tokens/.test(sql)) return { rows: [{}], rowCount: 1 };
  if (/FROM users WHERE id=\$1/.test(sql)) return { rows: [{ ...user }], rowCount: 1 };
  return { rows: [], rowCount: 0 };
};
class Pool { query(sql, p) { return query(sql, p); } async connect() { return { query, release() {} }; } on() {} async end() {} }

const load = Module._load;
Module._load = function (name, ...rest) {
  if (name === 'express') return express;
  if (name === 'pg') return { Pool, types: { setTypeParser() {} } };
  return load.call(this, name, ...rest);
};
process.env.JWT_SECRET = 'x'.repeat(48);
process.env.DATABASE_URL = 'postgres://stub/stub';
const { sign } = require('../server/auth/tokens');
const { createApp } = require('../server/app');
createApp({ config: require('../server/config'), redis: null });
Module._load = load;

async function run(route, headers) {
  const req = { headers, params: { id: '20000001', ref: '1' }, query: {}, body: {}, ip: '1.1.1.1', method: route.m.toUpperCase(), path: route.path };
  const out = { status: 200 };
  const res = { status(c) { out.status = c; return res; }, json() { out.done = true; return res; }, send() { out.done = true; return res; }, set() { return res; }, setHeader() {}, type() { return res; }, end() { out.done = true; } };
  for (const fn of route.fns) {
    let advanced = false;
    await fn(req, res, () => { advanced = true; });
    if (out.done || !advanced) break;
  }
  return out.status;
}
const admin = () => routes.filter((r) => String(r.path).startsWith('/api/admin'));

test('admin routes are mounted', () => { assert.ok(admin().length > 30, 'found ' + admin().length); });

test('every admin route rejects a request with no token', async () => {
  const bad = [];
  for (const r of admin()) { const s = await run(r, {}); if (s !== 401 && s !== 403) bad.push(`${r.m} ${r.path} -> ${s}`); }
  assert.deepEqual(bad, []);
});

test('every admin route rejects a signed-in normal user', async () => {
  const token = sign({ sub: user.id, sid: 's1' }, process.env.JWT_SECRET, 60);
  const bad = [];
  for (const r of admin()) { const s = await run(r, { authorization: 'Bearer ' + token }); if (s !== 403) bad.push(`${r.m} ${r.path} -> ${s}`); }
  assert.deepEqual(bad, []);
});

test('print inventory', () => {
  console.log('TOTAL', routes.length, 'ADMIN', admin().length);
  if (process.env.SHOW_ROUTES) {
    for (const r of routes) if (r.fns.length < 2) console.log('NOAUTH', r.m, r.path);
  }
});

test('every API path named in the admin UI exists on the server', () => {
  const fs = require('fs'), dir = __dirname + '/../public/';
  const files = ['admin.html', ...fs.readdirSync(dir + 'js').filter((f) => /admin/.test(f)).map((f) => 'js/' + f)];
  const have = routes.map((r) => String(r.path).split('/'));
  const missing = [];
  for (const f of files) for (const m of fs.readFileSync(dir + f, 'utf8').matchAll(/['"`](\/api\/[\w\-\/:.]*)/g)) {
    const want = m[1].replace(/\/$/, '').split('/');
    if (!have.some((h) => want.every((x, i) => h[i] !== undefined && (h[i] === x || h[i].startsWith(':'))))) missing.push(f + ' ' + m[1]);
  }
  assert.deepEqual(missing, []);
});
