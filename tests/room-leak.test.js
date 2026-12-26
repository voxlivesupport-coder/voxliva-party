'use strict';
// Room iframes are re-created on every visit; nothing they register on the parent page may outlive them.
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('frame engine in a room iframe removes its parent-store callback on unload', () => {
  const store = { map: {}, byId: {}, listeners: [], refresh: null, loaded: true };
  for (let visit = 0; visit < 25; visit++) {
    const pagehide = [];
    const doc = { body: {}, hidden: false, querySelectorAll: () => [], addEventListener() {}, getElementById: () => null };
    const win = { document: doc, parent: { VoxFrame: { _store: store } }, setInterval: () => 0, setTimeout: () => 0, requestAnimationFrame: () => 0,
      addEventListener: (e, fn) => { if (e === 'pagehide') pagehide.push(fn); }, MutationObserver: class { observe() {} }, console };
    win.window = win;
    vm.runInNewContext(read('public/js/vox-frame.js'), { window: win, document: doc, console, setTimeout: () => 0 });
    assert.equal(store.listeners.length, 1);
    pagehide.forEach((fn) => fn());
    assert.equal(store.listeners.length, 0, 'visit ' + visit);
  }
});

test('every room-page subscription on the shared socket has a matching off() on unload', () => {
  for (const f of ['frontend/room-bridge.inc.js', 'frontend/room-profile.inc.js']) {
    const s = read(f);
    const on = [...s.matchAll(/room\.on\('([^']+)'/g)].map((m) => m[1]);
    assert.ok(on.length, f);
    for (const ev of on) assert.ok(s.includes("room.off('" + ev + "'"), f + ' ' + ev);
    assert.ok(!/parent\.VoxRoom\.on\(/.test(s), f + ' subscribes without cleanup');
  }
  assert.match(read('public/js/vox-room.js'), /off: function \(evt, fn\)/);
});
