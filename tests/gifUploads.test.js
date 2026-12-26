'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const { detectImageType } = require('../server/services/photoService');

test('GIF signature is accepted by the upload validator', () => {
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);
  assert.equal(detectImageType(gif).ext, 'gif');
});
test('room theme / badge / cover accept an uploaded GIF path (was jpg|png|webp only)', () => {
  const src = read('server/services/roomService.js');
  assert.match(src, /ROOM_PHOTO = [^\n]*\(jpg\|png\|webp\|gif\)/);
  assert.match(read('frontend/room-bridge.inc.js'), /isUp = function \(x\) \{ return [^\n]*\(jpg\|png\|webp\|gif\)/);
});
test('photo pickers pass a GIF through instead of redrawing it on a canvas as a still JPEG', () => {
  const html = read('public/index.html');
  assert.ok(html.includes("if(f.type==='image/gif'){if(f.size>8388608){toast('That GIF is too large (max 8 MB)')"));
  assert.ok(html.includes("rd.onload=function(){if(f.type==='image/gif')"));
  for (const f of ['public/js/vox-api.js', 'public/js/vox-media.js']) assert.ok(read(f).includes("file.type === 'image/gif'"), f);
});
test('upload size cap fits an 8 MB GIF (server default and body parser limits)', () => {
  assert.match(read('server/config/index.js'), /UPLOAD_MAX_BYTES, 8 \* 1024 \* 1024/);
  for (const f of ['server/routes/users.js', 'server/routes/rooms.js']) assert.ok(read(f).includes("limit: '9mb'"), f);
});
