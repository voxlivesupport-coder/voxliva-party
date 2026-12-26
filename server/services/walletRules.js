'use strict';
// Pure wallet rules (no I/O) so they can be unit-tested without a database.

// Bean -> Diamond exchange table, taken from VoxLiva-Clean-Fixed.html (EX constant).
const EXCHANGE_TABLE = Object.freeze([
  [1000, 330], [10000, 3300], [100000, 33000], [1000000, 330000],
  [10000000, 3300000], [100000000, 33000000], [1000000000, 330000000]
]);

class WalletError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

function exchangeFor(beansToSpend) {
  const row = EXCHANGE_TABLE.find((r) => r[0] === Number(beansToSpend));
  if (!row) throw new WalletError('bad_exchange_amount', 'Unsupported exchange amount');
  return { beans: row[0], diamonds: row[1] };
}

function validateIdempotencyKey(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_\-:.]{8,80}$/.test(key)) {
    throw new WalletError('bad_idempotency_key', 'idempotencyKey must be 8-80 chars [A-Za-z0-9_-:.]');
  }
  return key;
}

function validateQuantity(q) {
  const n = Number(q);
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new WalletError('bad_quantity', 'Quantity must be an integer 1-9999');
  return n;
}

function giftTotal(unitCost, quantity) {
  const total = BigInt(unitCost) * BigInt(validateQuantity(quantity));
  if (total <= 0n || total > BigInt(Number.MAX_SAFE_INTEGER)) throw new WalletError('bad_amount', 'Invalid gift total');
  return Number(total);
}

// Splits a total into n integer shares that sum exactly to total (remainder spread one-by-one from the first share).
function splitEvenly(total, n) {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isInteger(n) || n < 1) throw new WalletError('bad_amount', 'Invalid split');
  const base = Math.floor(total / n); const rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

// 7-day sign-in rewards in DIAMONDS. Day 3 remains a zero-diamond day; non-diamond bonus items were removed from the UI.
const CHECKIN_REWARDS = Object.freeze([10000, 20000, 30000, 40000, 50000, 60000, 100000]);
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

module.exports = { CHECKIN_REWARDS, utcDay, splitEvenly, EXCHANGE_TABLE, WalletError, exchangeFor, validateIdempotencyKey, validateQuantity, giftTotal };
