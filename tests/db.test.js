'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

test('database retries transient connection acquisition once before starting a transaction', async () => {
  const connect = Pool.prototype.connect, end = Pool.prototype.end;
  let attempts = 0; const statements = [];
  Pool.prototype.connect = async function () {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('pool acquisition timeout'), { code: 'ETIMEDOUT' });
    return { query: async (sql) => { statements.push(sql); }, release() {} };
  };
  Pool.prototype.end = async function () {};
  const path = require.resolve('../server/db'); delete require.cache[path];
  const db = require('../server/db');
  try {
    assert.equal(await db.withTx(async () => 'ok'), 'ok');
    assert.equal(attempts, 2);
    assert.deepEqual(statements, ['BEGIN', 'COMMIT']);
  } finally {
    await db.close();
    Pool.prototype.connect = connect; Pool.prototype.end = end;
    delete require.cache[path];
  }
});
