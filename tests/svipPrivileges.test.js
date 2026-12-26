'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('../server/sip/privileges');
test('SVIP privileges follow the level, M1 only where the screen says so', () => {
  assert.equal(p.allowed({ sip_level: null, gifted: 0 }, 'hideVisitorRecords'), false);
  assert.equal(p.allowed({ sip_level: 2 }, 'hideVisitorRecords'), true);
  assert.equal(p.allowed({ sip_level: 3 }, 'hideOnlineStatus'), false);
  assert.equal(p.allowed({ gifted: 1000000 }, 'viewVisitors'), true);
  assert.equal(p.allowed({ gifted: 999999 }, 'avoidDisturbing'), false);
  assert.equal(p.allowed({ gifted: 5000000 }, 'gifAvatar'), false);
});
