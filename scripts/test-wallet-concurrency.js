'use strict';
// Real PostgreSQL concurrency acceptance test. Creates retained test rows in a disposable database.
const verifyUrl = process.env.VOX_WALLET_TEST_DATABASE_URL || '';
if (!verifyUrl) { console.error('Set VOX_WALLET_TEST_DATABASE_URL to a disposable database whose name contains test or verify.'); process.exit(2); }
let dbName = '';
try { dbName = new URL(verifyUrl).pathname.replace(/^\//, '').split('?')[0]; } catch (_) {}
if (!/(test|verify)/i.test(dbName)) { console.error('Refusing: database name must contain test or verify.'); process.exit(2); }
process.env.DATABASE_URL = verifyUrl;
process.env.AUTO_MIGRATE = 'false';
const crypto = require('crypto');
const db = require('../server/db');
const { migrate } = require('./migrate');
const store = require('../server/wallet/pgWalletStore');
const { createWalletService } = require('../server/services/walletService');
const wallet = createWalletService({ store });

(async () => {
  try {
    await migrate(db.getPool());
    const publicId = String(crypto.randomInt(10000000, 99999999));
    const user = (await db.getPool().query("INSERT INTO users(public_id,display_name,role) VALUES($1,'[WALLET CONCURRENCY TEST]','admin') RETURNING id", [publicId])).rows[0];
    await db.getPool().query('INSERT INTO wallets(user_id,diamonds,beans) VALUES($1,50,0)', [user.id]);
    await db.getPool().query("INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key,meta) VALUES($1,'diamonds',50,50,'test_seed','wallet_test',$2,'{}')", [user.id, 'wallet-test-seed:' + publicId]);

    const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) => wallet.withWallets([user.id], async ({ apply }) => {
      await apply({ userId: user.id, currency: 'diamonds', delta: -1, kind: 'wallet_concurrency_test', idempotencyKey: `wallet-test-${publicId}-${i}` });
      return true;
    })));
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const insufficient = results.filter((r) => r.status === 'rejected' && r.reason && r.reason.code === 'insufficient_balance').length;
    const unexpected = results.filter((r) => r.status === 'rejected' && (!r.reason || r.reason.code !== 'insufficient_balance'));
    const balance = (await db.getPool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [user.id])).rows[0].diamonds;
    const ledger = (await db.getPool().query("SELECT COALESCE(SUM(delta),0)::numeric AS total FROM wallet_ledger WHERE user_id=$1 AND currency='diamonds'", [user.id])).rows[0].total;
    if (succeeded !== 50 || insufficient !== 50 || unexpected.length || Number(balance) !== 0 || Number(ledger) !== 0) {
      throw new Error(`wallet concurrency mismatch: success=${succeeded}, insufficient=${insufficient}, unexpected=${unexpected.length}, balance=${balance}, ledger=${ledger}`);
    }

    const key = `wallet-test-admin-${publicId}`;
    const first = await wallet.adminAdjust({ adminId: user.id, userId: user.id, currency: 'diamonds', delta: 10, reason: 'Postgres idempotency test', idempotencyKey: key });
    const second = await wallet.adminAdjust({ adminId: user.id, userId: user.id, currency: 'diamonds', delta: 10, reason: 'Postgres idempotency test', idempotencyKey: key });
    const finalBalance = (await db.getPool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [user.id])).rows[0].diamonds;
    if (first.replayed || !second.replayed || Number(finalBalance) !== 10) throw new Error('admin idempotency replay failed');

    const concurrencyReport = [];
    for (const concurrentUsers of [10, 25, 50, 100]) {
      const ids = [];
      for (let i = 0; i < concurrentUsers; i++) {
        const pid = `wc-${publicId}-${concurrentUsers}-${i}`;
        const u = (await db.getPool().query("INSERT INTO users(public_id,display_name) VALUES($1,$2) RETURNING id", [pid, '[WALLET SCALE TEST]'])).rows[0];
        await db.getPool().query('INSERT INTO wallets(user_id,diamonds,beans) VALUES($1,100,0)', [u.id]);
        await db.getPool().query("INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key,meta) VALUES($1,'diamonds',100,100,'test_seed','wallet_test',$2,'{}')", [u.id, `wallet-scale-seed:${pid}`]);
        ids.push(u.id);
      }
      const out = await Promise.allSettled(Array.from({ length: 100 }, (_, i) => wallet.withWallets([ids[i % concurrentUsers]], async ({ apply }) => {
        await apply({ userId: ids[i % concurrentUsers], currency: 'diamonds', delta: -1, kind: 'wallet_scale_test', idempotencyKey: `wallet-scale-${publicId}-${concurrentUsers}-${i}` });
      })));
      const unexpected = out.filter((r) => r.status === 'rejected');
      if (unexpected.length) throw new Error(`${concurrentUsers}-user wallet scale had ${unexpected.length} unexpected failures`);
      for (const id of ids) {
        const balance = Number((await db.getPool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [id])).rows[0].diamonds);
        const ledger = Number((await db.getPool().query("SELECT COALESCE(SUM(delta),0)::numeric AS total FROM wallet_ledger WHERE user_id=$1 AND currency='diamonds'", [id])).rows[0].total);
        if (balance !== ledger) throw new Error(`ledger mismatch at ${concurrentUsers} users: wallet=${balance}, ledger=${ledger}`);
      }
      concurrencyReport.push({ concurrentUsers, requests: 100, rejected: 0, poolTotal: db.getPool().totalCount, poolIdle: db.getPool().idleCount, poolWaiting: db.getPool().waitingCount });
    }

    console.log(JSON.stringify({ status: 'VERIFIED', database: dbName, userPublicId: publicId, parallelDebits: 100, successfulDebits: succeeded, rejectedInsufficient: insufficient, finalBalanceAfterDuplicateAdminAdjust: Number(finalBalance), adminSecondCallReplayed: second.replayed, concurrencyReport }, null, 2));
  } catch (e) { console.error('WALLET_CONCURRENCY_FAILED:', e.message); process.exitCode = 1; }
  finally { await db.close(); }
})();
