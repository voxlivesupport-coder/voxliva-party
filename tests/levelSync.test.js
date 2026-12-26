'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { levelOfGifted, levelFields } = require('../server/services/level');
test('level follows total gifted diamonds', () => {
  assert.equal(levelOfGifted(0), 1); assert.equal(levelOfGifted(4999999), 1); assert.equal(levelOfGifted(5000000), 2); assert.equal(levelOfGifted(11000000), 3);
});
test('card fields: stats win over the stored level', () => {
  assert.deepEqual(levelFields({ level: 1, gifted: '5000000' }), { level: 2, gifted: 5000000, received: 0 });
  assert.deepEqual(levelFields({ level: 7 }), { level: 7 });
});
