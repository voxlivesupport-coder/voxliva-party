'use strict';
// Regression tests for the 2026-12-01 bug-fix pass (Create ID, Create Room, profile photo).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { migrate } = require('../scripts/migrate');
const { errorBody } = require('../server/routes/adapter');
const { createRoomService } = require('../server/services/roomService');
const { createMemoryRoomStore: memoryRoomStore } = require('./helpers/memoryRoomStore');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// A fake pg pool that records SQL and tracks which migrations are "applied".
function fakePool(applied = []) {
  const log = []; const done = new Set(applied);
  const client = {
    async query(sql, params) {
      log.push(String(sql).trim().split('\n')[0].slice(0, 60));
      if (/INSERT INTO schema_migrations/.test(sql)) done.add(params[0]);
      return { rows: [] };
    },
    release() { log.push('release'); }
  };
  return { log, done, async connect() { return client; }, async query(sql) { if (/SELECT name FROM schema_migrations/.test(sql)) return { rows: [...done].map((name) => ({ name })) }; return { rows: [] }; } };
}

test('migrate: takes the advisory lock, applies only missing migrations, releases the lock', async () => {
  const files = fs.readdirSync(path.join(__dirname, '..', 'database', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const pool = fakePool(files.slice(0, -2)); // last two are pending
  const applied = await migrate(pool);
  assert.deepStrictEqual(applied, files.slice(-2));
  assert.ok(pool.log[0].includes('pg_advisory_lock'));
  assert.ok(pool.log.some((l) => l.includes('pg_advisory_unlock')));
  assert.deepStrictEqual(await migrate(pool), []); // second run: nothing to do
});

test('server.js runs migrations before listening and never crashes the boot if they fail', () => {
  const s = read('server.js');
  assert.ok(s.indexOf("require('./scripts/migrate')") > 0 && s.indexOf("require('./scripts/migrate')") < s.indexOf('server.listen'));
  assert.match(s, /AUTO_MIGRATE/);
  assert.match(s, /catch \(e\) \{ console\.error\('\[migrate\] FAILED/);
});

test('migrations contain what Create ID (005 birthday/gender) and Create Room (009 seat 8) need', () => {
  assert.match(read('database/migrations/005_profile_fields.sql'), /birthday DATE/);
  assert.match(read('database/migrations/009_owner_top_seat.sql'), /BETWEEN 0 AND 8/);
});

test('photo upload routes read any image/* or octet-stream body (phones send image/jpg, heic, ...)', () => {
  for (const f of ['server/routes/users.js', 'server/routes/rooms.js']) {
    const s = read(f);
    assert.ok(!/type: \['image\/jpeg', 'image\/png', 'image\/webp'\]/.test(s), f + ' still has the strict list');
    assert.match(s, /startsWith\('image\/'\)/);
    assert.match(s, /application\/octet-stream/);
  }
});

test('onboarding photo is downscaled before upload and uses the authenticated api() helper', () => {
  const s = read('public/js/vox-api.js');
  assert.match(s, /\.then\(shrink\)\.then\(function \(blob\) \{\s*return api\('\/api\/users\/me\/photo'/);
});

test('error body carries roomId for room_exists so the client can reach the existing room', () => {
  const e = Object.assign(new Error('x'), { code: 'room_exists', status: 409, roomId: '123456' });
  assert.strictEqual(errorBody(e).body.roomId, '123456');
});

test('creating a second room returns room_exists with the existing room id', async () => {
  const user = { id: 1, public_id: '10000001', display_name: 'Owner', role: 'user' };
  const store = memoryRoomStore([user]);
  const svc = createRoomService({ store });
  const first = (await svc.createRoom(user, { name: 'One' })).room;
  await assert.rejects(svc.createRoom(user, { name: 'Two' }), (e) => e.code === 'room_exists' && e.roomId === first.public_id);
});

test('pgStore only writes the user row when an admin promotion is really needed', () => {
  const s = read('server/auth/pgStore.js');
  assert.ok(!/UPDATE users SET role=CASE/.test(s));
  assert.match(s, /promoteAllowlisted/);
});

test('internal error detail is hidden by default and shown only with EXPOSE_ERRORS=true (never in production)', () => {
  const err = new Error('column "birthday" of relation "users" does not exist at postgres://u:pw@h/db');
  const old = { e: process.env.EXPOSE_ERRORS, n: process.env.NODE_ENV };
  try {
    delete process.env.EXPOSE_ERRORS; delete process.env.NODE_ENV;
    assert.strictEqual(errorBody(err).body.detail, undefined);
    process.env.EXPOSE_ERRORS = 'true';
    const d = errorBody(err).body.detail;
    assert.match(d, /birthday/); assert.ok(!/pw@h/.test(d));
    process.env.NODE_ENV = 'production';
    assert.strictEqual(errorBody(err).body.detail, undefined);
  } finally {
    if (old.e === undefined) delete process.env.EXPOSE_ERRORS; else process.env.EXPOSE_ERRORS = old.e;
    if (old.n === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = old.n;
  }
});
