'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { validateSvga } = require('../server/assets/svgaValidator');
const { inspectSvga } = require('../server/assets/svgaInfo');

const root = path.join(__dirname, '..');
const NEW = ['lime_city_supercar', 'white_stallion', 'neon_city_racer'];
const migration = fs.readFileSync(path.join(root, 'database', 'migrations', '022_more_vehicles.sql'), 'utf8');

for (const name of NEW) {
  test(`vehicle ${name}: valid SVGA, has sound, fits the 5 s entry window, poster present, migration row matches the file`, () => {
    const file = path.join(root, 'public', 'assets', 'vehicles', name + '.svga');
    const buf = fs.readFileSync(file);
    assert.equal(validateSvga(buf).format, 'svga2');
    const info = inspectSvga(buf);
    assert.equal(info.hasAudio, true, 'must carry its sound');
    assert.ok(info.seconds <= 5, 'the player stops an entry effect after 5 s');
    assert.ok(info.frames > 0 && info.sprites === info.frames);
    assert.ok(buf.length < 8 * 1024 * 1024, 'stays under the admin upload limit');
    assert.ok(fs.existsSync(path.join(root, 'public', 'assets', 'vehicles', name + '.poster.webp')));
    const row = migration.split('\n').find((l) => l.includes(`/assets/vehicles/${name}.svga`));
    assert.ok(row, 'seeded in 022_more_vehicles.sql');
    assert.ok(row.includes(`, ${buf.length})`) || row.includes(`, ${buf.length}) `) || row.includes(`${buf.length}`), 'bytes in the migration match the file');
    assert.ok(row.includes(`${info.frames}, true`), 'frame count + audio flag match');
  });

  test(`vehicle ${name}: the sound entry is readable the same way the browser player reads it`, () => {
    const movie = zlib.inflateSync(fs.readFileSync(path.join(root, 'public', 'assets', 'vehicles', name + '.svga')));
    assert.ok(movie.includes(Buffer.from('audio_0')));
    assert.ok(movie.includes(Buffer.from('ID3')) || movie.includes(Buffer.from([0xff, 0xfb])) || movie.includes(Buffer.from([0xff, 0xf3])), 'mp3 data embedded');
  });
}
