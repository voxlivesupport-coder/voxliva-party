'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateSvga } = require('../server/assets/svgaValidator');
const root = path.join(__dirname, '..');

test('two new shop frames: valid SVGA files, seeded active at 200000 Diamonds', () => {
  const sql = fs.readFileSync(path.join(root, 'database/migrations/025_two_new_shop_frames.sql'), 'utf8');
  for (const [id, file] of [['golden_ring', 'golden_ring_frame.svga'], ['emerald_ring', 'emerald_ring_frame.svga']]) {
    assert.ok(sql.includes("'" + id + "'") && sql.includes('/assets/' + file));
    const r = validateSvga(fs.readFileSync(path.join(root, 'public/assets', file))); assert.equal(r.format, 'svga2');
  }
  assert.equal((sql.match(/200000, NULL, true/g) || []).length, 2, 'price 200000, permanent, active');
  assert.ok(/ON CONFLICT \(id\) DO NOTHING/.test(sql), 'idempotent');
});
