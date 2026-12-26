'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
const { validateSvga } = require('../server/assets/svgaValidator'); const { messageBn, BN } = require('../server/assets/errorMessagesBn');
const dir = path.join(__dirname, '..', 'public', 'assets');
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
test('accepts the shipped SVGA frames', () => { for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svga'))) assert.strictEqual(validateSvga(fs.readFileSync(path.join(dir, f))).format, 'svga2'); });
test('rejects SVG text, empty, corrupt zlib, wrong structure', () => {
  assert.strictEqual(code(() => validateSvga(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))), 'svga_bad_magic');
  assert.strictEqual(code(() => validateSvga(Buffer.alloc(0))), 'empty_upload');
  assert.strictEqual(code(() => validateSvga(Buffer.from([0x78, 0x9c, 1, 2, 3]))), 'svga_bad_zlib');
  assert.strictEqual(code(() => validateSvga(zlib.deflateSync(Buffer.from('hello world, not protobuf')))), 'svga_bad_structure');
});
test('enforces 8 MB limit', () => { assert.strictEqual(code(() => validateSvga(Buffer.alloc(8 * 1048576 + 1, 0x78))), 'too_large'); });
test('zip-bomb is rejected', () => { assert.ok(['svga_bad_zlib', 'svga_too_big_inflated'].includes(code(() => validateSvga(zlib.deflateSync(Buffer.alloc(70 * 1048576)))))); });
test('Bengali messages cover codes and fall back', () => { assert.ok(BN.svga_bad_magic && BN.doctype_not_allowed); assert.ok(messageBn('zzz').length > 5); });
