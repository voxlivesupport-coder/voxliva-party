'use strict';
// SVGA validation (does NOT trust the file extension). Supports SVGA 2.x (zlib-compressed protobuf) and
// SVGA 1.x (ZIP archive containing movie.spec). Bounded inflate prevents zip-bombs.
const zlib = require('zlib');
const crypto = require('crypto');

const MAX_BYTES = 8 * 1024 * 1024;            // 8 MB upload limit
const MAX_INFLATED = 64 * 1024 * 1024;        // decompression-bomb guard
const MAX_RATIO = 200;

class SvgaRejectedError extends Error {
  constructor(code, message, status = 400) { super(message); this.name = 'SvgaRejectedError'; this.code = code; this.status = status; }
}
const rej = (c, m, s) => { throw new SvgaRejectedError(c, m, s); };

function validateSvga(buffer, { maxBytes = MAX_BYTES } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) rej('empty_upload', 'Empty upload');
  if (buffer.length > maxBytes) rej('too_large', `SVGA too large (max ${Math.round(maxBytes / 1048576)} MB)`, 413);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  // SVGA 1.x: ZIP local-file header
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (!buffer.includes(Buffer.from('movie.spec'))) rej('svga_bad_structure', 'ZIP does not contain movie.spec');
    return { format: 'svga1', bytes: buffer.length, sha256, inflatedBytes: null };
  }
  // SVGA 2.x: zlib stream (CMF 0x78)
  if (buffer[0] !== 0x78 || ((buffer[0] << 8) | buffer[1]) % 31 !== 0) rej('svga_bad_magic', 'Not an SVGA file (bad header)');
  let inflated;
  try { inflated = zlib.inflateSync(buffer, { maxOutputLength: MAX_INFLATED }); }
  catch (e) { rej(/maxOutputLength|larger than/i.test(String(e.message)) ? 'svga_too_big_inflated' : 'svga_bad_zlib', 'SVGA data cannot be decompressed'); }
  if (inflated.length / buffer.length > MAX_RATIO) rej('svga_bad_zlib', 'Suspicious compression ratio');
  // protobuf MovieEntity: first field is tag 0x0A (field 1 "version", length-delimited)
  if (inflated.length < 8 || inflated[0] !== 0x0a) rej('svga_bad_structure', 'Not a valid SVGA movie');
  const vlen = inflated[1];
  if (vlen < 1 || vlen > 16 || !/^[0-9.]+$/.test(inflated.slice(2, 2 + vlen).toString('latin1'))) rej('svga_bad_structure', 'Missing SVGA version');
  return { format: 'svga2', version: inflated.slice(2, 2 + vlen).toString('latin1'), bytes: buffer.length, sha256, inflatedBytes: inflated.length };
}

module.exports = { validateSvga, SvgaRejectedError, MAX_BYTES };
