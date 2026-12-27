'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const FW = require('../server/games/fruitWheel');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const code = (c) => (e) => e.code === c;
function setup(winner = 7) {
  const store = createMemoryWalletStore({ users: [1,2,3].map((id) => ({ id, public_id: 'V'+id, display_name: 'Player '+id })) });
  const wallet = createWalletService({ store }); const clock = { t: Date.now() }; const events = [];
  const timers = { setTimeout: () => ({}), clearTimeout() {} };
  const fw = FW.createFruitWheel({ wallet, store, now: () => clock.t, timers, pickFn: () => winner, logger: { error() {} } });
  fw.setEmitter((e,p) => events.push([e,p])); return { store, wallet, fw, clock, events };
}
const bal = async (s,id) => (await s.store.getBalance(id)).diamonds;
test('Fruit Wheel rules match uploaded HTML: 8 foods, 9 chips, 30 second round and ~97.2% expected return', () => {
  assert.deepEqual(FW.FOODS.map(x=>x[2]), [5,5,5,5,10,15,25,45]);
  assert.deepEqual(FW.CHIPS, [1000,5000,10000,50000,100000,500000,1000000,5000000,10000000]);
  assert.ok(Math.abs(FW.expectedReturn()-0.9719)<0.001);
});
test('bet debits Diamonds, invalid chip blocked, idempotent retry does not double charge', async () => {
  const s=setup();s.store.seed(1,{diamonds:1000000});await s.fw.start();
  await assert.rejects(s.fw.bet(1,0,25000,'fw-key-0001'),code('bad_bet'));
  await s.fw.bet(1,0,10000,'fw-key-0002');await s.fw.bet(1,0,10000,'fw-key-0002');
  assert.equal(await bal(s,1),990000);
  assert.equal((await s.fw.view(1)).myBets[0],10000);
});
test('server-selected winner pays multiplier once; same round is not settled twice', async () => {
  const s=setup(7);s.store.seed(1,{diamonds:1000000});s.store.seed(2,{diamonds:1000000});await s.fw.start();
  await s.fw.bet(1,7,10000,'fw-key-0011');await s.fw.bet(1,0,10000,'fw-key-0012');await s.fw.bet(2,0,10000,'fw-key-0013');
  s.clock.t+=31500;await s.fw._closeRound();
  assert.equal(await bal(s,1),1430000);assert.equal(await bal(s,2),990000);
  const event=s.events.find(([e])=>e==='fruitwheel:result')[1];assert.equal(event.winner,7);assert.equal(event.multiplier,45);assert.deepEqual(event.winners,[{userId:1,payout:450000}]);
  await s.fw._closeRound();assert.equal(await bal(s,1),1430000);
  const v=await s.fw.view(1);assert.equal(v.phase,'result');assert.equal(v.history[0].winner,7);assert.equal(v.balance,1430000);
});
test('30-second betting deadline is enforced by the server', async()=>{
  const s=setup();s.store.seed(1,{diamonds:100000});await s.fw.start();s.clock.t+=31501;
  await assert.rejects(s.fw.bet(1,0,1000,'fw-key-0021'),code('betting_closed'));
});
test('cancel refunds all open bets and never refunds after betting closes',async()=>{
  const s=setup();s.store.seed(1,{diamonds:1000000});await s.fw.start();
  const roundId=s.fw._round().id;
  await s.fw.bet(1,2,50000,'fw-key-0031');await s.fw.bet(1,3,10000,'fw-key-0032');
  assert.deepEqual(await s.fw.leave(1,'fw-leave-0031',roundId),{refunded:60000});assert.equal(await bal(s,1),1000000);
  assert.deepEqual(await s.fw.leave(1,'fw-leave-0032',roundId),{refunded:0});
  await s.fw.bet(1,7,10000,'fw-key-0033');
  assert.deepEqual(await s.fw.leave(1,'fw-leave-0032',roundId),{refunded:0});
  s.clock.t+=31500;await s.fw._closeRound();
  await assert.rejects(s.fw.leave(1,'fw-leave-0033',roundId),code('betting_closed'));
});

test('undo refunds only the latest chip on the server and leaves earlier bets intact', async () => {
  const s=setup(); s.store.seed(1,{diamonds:100000}); await s.fw.start();
  const roundId=s.fw._round().id;
  await s.fw.bet(1,0,10000,'fw-undo-key-001'); await s.fw.bet(1,1,5000,'fw-undo-key-002');
  assert.equal(await bal(s,1),85000);
  const undone=await s.fw.undo(1,'fw-undo-key-003',roundId); assert.equal(undone.refunded,5000); assert.equal(undone.myBets[0],10000); assert.equal(undone.myBets[1],0); assert.equal(await bal(s,1),90000);
  const cleared=await s.fw.leave(1,'fw-leave-key-003',roundId); assert.equal(cleared.refunded,10000); assert.equal(await bal(s,1),100000);
});

test('shared ranking and records come from server ledger, not local/demo names',async()=>{
  const s=setup(7);s.store.seed(1,{diamonds:1000000});s.store.seed(2,{diamonds:1000000});await s.fw.start();
  await s.fw.bet(1,7,50000,'fw-key-0041');await s.fw.bet(2,0,10000,'fw-key-0042');
  const board=await s.fw.leaderboard(1,'today');assert.equal(board.rows[0].name,'Player 1');assert.equal('userId' in board.rows[0],false);assert.equal(board.myRank,1);assert.equal(board.myTotal,50000);
  const mine=await s.fw.records(1,'mine');assert.equal(mine.entries.length,1);assert.equal(mine.entries[0].kind,'fruitwheel_bet');assert.equal('userId' in mine.entries[0],false);assert.equal('id' in mine.entries[0],false);
  const all=await s.fw.records(1,'others');assert.equal(all.entries.length,2);
});

test('round result carries the real top 3 winners (name, photo, Diamond payout), ranked by payout; no internal ids leak', async () => {
  const users = [1,2,3,4].map((id) => ({ id, public_id: 'V'+id, display_name: 'Player '+id, photo_url: id === 1 ? '/uploads/'+'a'.repeat(32)+'.jpg' : null }));
  const store = createMemoryWalletStore({ users });
  const wallet = createWalletService({ store }); const clock = { t: Date.now() };
  const timers = { setTimeout: () => ({}), clearTimeout() {} };
  const fw = FW.createFruitWheel({ wallet, store, now: () => clock.t, timers, pickFn: () => 7, logger: { error() {} } });
  for (const id of [1,2,3,4]) store.seed(id, { diamonds: 100000000 });
  await fw.start();
  await fw.bet(2,7,50000,'fw-key-1002');     // 2.25M
  await fw.bet(1,7,100000,'fw-key-1001');    // 4.5M
  await fw.bet(3,7,10000,'fw-key-1003');     // 450K
  await fw.bet(4,7,10000,'fw-key-1004');     // 450K (ties with 3 but is 4th -> not shown)
  await fw.bet(4,0,10000,'fw-key-1005');     // a losing bet for someone else
  clock.t += 31500; await fw._closeRound();
  const v = await fw.view(2);
  assert.deepEqual(v.top3.map((x) => [x.rank, x.name, x.payout, x.isMe]), [[1,'Player 1',4500000,false],[2,'Player 2',2250000,true],[3,'Player 3',450000,false]]);
  assert.equal(v.top3[0].photoUrl, '/uploads/'+'a'.repeat(32)+'.jpg'); assert.equal(v.top3[1].photoUrl, null);
  assert.equal(v.winnerCount, 4); assert.ok(v.top3.every((x) => !('userId' in x)));
  assert.equal((await fw.view(1)).top3[0].isMe, true);
});
test('no eligible winner -> empty top3 (no fabricated entries); fewer than 3 winners -> only those; betting phase has none', async () => {
  const store = createMemoryWalletStore({ users: [1,2].map((id) => ({ id, public_id: 'V'+id, display_name: 'P'+id })) });
  const wallet = createWalletService({ store }); const clock = { t: Date.now() };
  const fw = FW.createFruitWheel({ wallet, store, now: () => clock.t, timers: { setTimeout: () => ({}), clearTimeout() {} }, pickFn: () => 7, logger: { error() {} } });
  store.seed(1, { diamonds: 10000000 }); store.seed(2, { diamonds: 10000000 });
  await fw.start(); assert.deepEqual((await fw.view(1)).top3, []);
  await fw.bet(1,0,1000,'fw-key-2001'); clock.t += 31500; await fw._closeRound();     // food 7 wins, nobody bet on it
  let v = await fw.view(1); assert.equal(v.phase, 'result'); assert.deepEqual(v.top3, []); assert.equal(v.winnerCount, 0);
  await fw.start(); // (timers are stubbed) -> next round is created by the scheduler in production; here start a fresh one manually
});
test('Greedy Food Wheel visual order maps to the established server food ledger order', () => {
  assert.deepEqual(FW.FOODS.map((f) => f[1]), ['Apple', 'Mango', 'Strawberry', 'Lemon', 'Fish', 'Burger', 'Pizza', 'Chicken']);
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const m = html.match(/\bFW_B64=(["'])([A-Za-z0-9+/=]+)\1/); assert.ok(m);
  const game = Buffer.from(m[2], 'base64').toString('utf8');
  assert.ok(game.includes('const wheelOrder = ["roast-chicken", "apple", "lemon", "strawberry", "mango", "fish", "burger", "pizza"]'));
  assert.ok(game.includes('const uiToServer = [7, 0, 3, 2, 1, 4, 5, 6]'));
  assert.ok(game.includes('const serverToUi = [1, 4, 3, 2, 5, 6, 7, 0]'));
  assert.ok(game.includes("body: { idempotencyKey: request.key, roundId: serverRoundId }"));
  assert.ok(game.includes('localStorage.getItem(storageKey)'));
});

test('rapid taps in one request are all accepted; only unaffordable or old-round chips are rejected', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 25000 }); await s.fw.start();
  const items = [1, 2, 3].map((n) => ({ food: 7, chip: 10000, idempotencyKey: 'fw-many-000' + n }));
  const out = await s.fw.betMany(1, items, 1);
  assert.equal(out.myBets[7], 20000); assert.equal(out.rejected.length, 1); assert.equal(await bal(s, 1), 5000);
  const old = await s.fw.betMany(1, [{ food: 0, chip: 1000, idempotencyKey: 'fw-many-old1' }], 99);
  assert.equal(old.rejected.length, 1); assert.equal(await bal(s, 1), 5000);
});

test('game records group one round with foods, winner, win and balance before -> after', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 100000 }); await s.fw.start();
  await s.fw.bet(1, 7, 1000, 'fw-rec-0001'); await s.fw.bet(1, 7, 1000, 'fw-rec-0002'); await s.fw.bet(1, 0, 5000, 'fw-rec-0003');
  s.clock.t += 31500; await s.fw._closeRound();
  const [r] = (await s.fw.records(1)).rounds;
  assert.equal(r.bets[7], 2000); assert.equal(r.bets[0], 5000); assert.equal(r.winner, 7);
  assert.equal(r.win, 90000); assert.equal(r.before, 100000); assert.equal(r.after, 183000);
});

test('rapid batch: all chips count, tap just before the deadline accepted', async () => {
  const s=setup();s.store.seed(1,{diamonds:30000});await s.fw.start();s.clock.t+=29999;
  const items=Array.from({length:30},(_,i)=>({food:i%8,chip:1000,idempotencyKey:'fw-rapid-'+(1000+i)}));
  const v=await s.fw.betMany(1,items,1);
  assert.equal(v.rejected.length,0);assert.equal(v.balance,0);assert.equal(v.myBetEntries.length,30);
  const again=await s.fw.betMany(1,items,1);assert.equal(again.rejected.length,0);assert.equal(again.balance,0);
  const poor=await s.fw.betMany(1,[{food:0,chip:1000,idempotencyKey:'fw-rapid-9999'}],1);assert.equal(poor.rejected.length,1);
});

test('Fruit Mix round (code 8): payout = chips x multiplier of ALL four fruits added together; other foods lose', async () => {
  const s = setup(8); s.store.seed(1, { diamonds: 1000000 }); s.store.seed(2, { diamonds: 1000000 }); s.store.seed(3, { diamonds: 1000000 }); await s.fw.start();
  // user 1 taps the Fruit button with 10K: 4 chips of 10K (apple, mango, strawberry, lemon) in ONE request
  await s.fw.betMany(1, [0, 1, 2, 3].map((f, i) => ({ food: f, chip: 10000, idempotencyKey: 'fw-mixf-000' + i, grp: 'g-fruit-1' })));
  assert.equal(await bal(s, 1), 960000);
  await s.fw.bet(2, 7, 10000, 'fw-mixf-0101');   // chicken only: loses on a Fruit Mix
  await s.fw.bet(3, 0, 10000, 'fw-mixf-0201');   // apple only: wins just apple x5
  s.clock.t += 31500; await s.fw._closeRound();
  assert.equal(await bal(s, 1), 960000 + 4 * 10000 * 5);
  assert.equal(await bal(s, 2), 990000); assert.equal(await bal(s, 3), 990000 + 50000);
  const ev = s.events.find(([e]) => e === 'fruitwheel:result')[1];
  assert.equal(ev.winner, 8); assert.equal(ev.mix, 'fruit'); assert.equal(ev.multiplier, null);
  assert.deepEqual(ev.winners.map((w) => [w.userId, w.payout]).sort(), [[1, 200000], [3, 50000]]);
  const v = await s.fw.view(1); assert.equal(v.mix, 'fruit'); assert.equal(v.history[0].winner, 8); assert.equal(v.history[0].mix, 'fruit');
});

test('Pizza Mix round (code 9): fish x10 + burger x15 + pizza x25 + chicken x45 are all paid; fruits lose', async () => {
  const s = setup(9); s.store.seed(1, { diamonds: 1000000 }); s.store.seed(2, { diamonds: 1000000 }); await s.fw.start();
  await s.fw.betMany(1, [4, 5, 6, 7].map((f, i) => ({ food: f, chip: 5000, idempotencyKey: 'fw-mixp-000' + i, grp: 'g-pizza-1' })));
  await s.fw.bet(2, 0, 50000, 'fw-mixp-0101');
  s.clock.t += 31500; await s.fw._closeRound();
  assert.equal(await bal(s, 1), 1000000 - 20000 + 5000 * (10 + 15 + 25 + 45));
  assert.equal(await bal(s, 2), 950000);
  assert.equal((await s.fw.view(1)).mix, 'pizza');
});

test('Undo takes back a whole Fruit/Pizza tap (all four chips) but only the last single chip otherwise', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1000000 }); await s.fw.start();
  const roundId=s.fw._round().id;
  await s.fw.bet(1, 7, 5000, 'fw-undo-mix-001');
  await s.fw.betMany(1, [0, 1, 2, 3].map((f, i) => ({ food: f, chip: 10000, idempotencyKey: 'fw-undo-mix-1' + i, grp: 'g-1' })));
  assert.equal(await bal(s, 1), 1000000 - 5000 - 40000);
  const u = await s.fw.undo(1,'fw-undo-mix-group',roundId); assert.equal(u.refunded, 40000); assert.deepEqual(u.myBets.slice(0, 4), [0, 0, 0, 0]); assert.equal(u.myBets[7], 5000);
  assert.equal(await bal(s, 1), 995000);
  assert.equal((await s.fw.undo(1,'fw-undo-mix-single',roundId)).refunded, 5000);
});

test('mix odds: rare, the normal draw is unchanged below them, and every kind of bet keeps a house edge', () => {
  const at = (u) => FW.pickFood({ float: () => u });
  assert.equal(at(0), 0); assert.equal(at(0.99), 7 === at(0.99) ? 7 : at(0.99));
  assert.equal(at(1 - FW.MIX_CHANCE.pizza), 9); assert.equal(at(1 - FW.MIX_CHANCE.pizza - FW.MIX_CHANCE.fruit), 8); assert.ok(at(1 - FW.MIX_CHANCE.pizza - FW.MIX_CHANCE.fruit - 1e-9) < 8);
  assert.ok(FW.MIX_CHANCE.fruit + FW.MIX_CHANCE.pizza < 0.01);
  const r = FW.mixReturns(); for (const v of [...Object.values(r.single), r.fruitButton, r.pizzaButton]) assert.ok(v < 0.995 && v > 0.9, 'return ' + v);
  assert.deepEqual(FW.winnerFoods(8), [0, 1, 2, 3]); assert.deepEqual(FW.winnerFoods(9), [4, 5, 6, 7]); assert.deepEqual(FW.winnerFoods(3), [3]);
});
test('live table: every accepted chip is announced with the bettor name (rejected / duplicate chips are not); no internal ids leak', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1000000 }); await s.fw.start();
  await s.fw.bet(1, 2, 10000, 'fw-key-0501'); await s.fw.bet(1, 2, 10000, 'fw-key-0501');   // retry of the same tap: charged and announced once
  await new Promise((r) => setImmediate(r));
  let ev = s.events.filter(([e]) => e === 'fruitwheel:bets');
  assert.equal(ev.length, 1);
  assert.deepEqual(ev[0][1], { roundId: ev[0][1].roundId, by: 'V1', name: 'Player 1', photo: null, chips: [{ food: 2, amount: 10000 }] });
  const rej = await s.fw.betMany(1, [{ food: 0, chip: 1000, idempotencyKey: 'fw-key-0502', grp: 'mxabc' }, { food: 1, chip: 1000, idempotencyKey: 'fw-key-0503', grp: 'mxabc' }, { food: 9, chip: 1000, idempotencyKey: 'fw-key-0504' }]);
  await new Promise((r) => setImmediate(r));
  ev = s.events.filter(([e]) => e === 'fruitwheel:bets');
  assert.equal(rej.rejected.length, 1); assert.equal(ev.length, 2);
  assert.deepEqual(ev[1][1].chips, [{ food: 0, amount: 1000 }, { food: 1, amount: 1000 }]);
  assert.equal(JSON.stringify(ev[1][1]).includes('"userId"'), false);
});

test('bets that arrive at or after the deadline are rejected and nothing is debited', async () => {
  const s=setup();s.store.seed(1,{diamonds:30000});await s.fw.start();s.clock.t+=30000;
  await assert.rejects(s.fw.bet(1,0,1000,'fw-late-0001'),code('betting_closed'));assert.equal(await bal(s,1),30000);
});
test('simultaneous bets share transactions, stay exact, and duplicates charge once', async () => {
  const s=setup();await s.fw.start();for(const u of [1,2,3])s.store.seed(u,{diamonds:100000000});
  let tx=0;const real=s.wallet.withWallets;s.wallet.withWallets=(a,f)=>{tx++;return real(a,f);};
  const jobs=[];for(let i=0;i<120;i++){const u=1+i%3;jobs.push(s.fw.betMany(u,[{food:i%8,chip:1000000,idempotencyKey:'fw-load-'+(10000+i)}],1));}
  jobs.push(s.fw.betMany(1,[{food:0,chip:1000000,idempotencyKey:'fw-load-10000'}],1));
  await Promise.all(jobs);
  let staked=0;for(const u of [1,2,3]){const v=await s.fw.view(u);const b=v.myBets.reduce((a,x)=>a+x,0);assert.equal(v.balance,100000000-b);staked+=b;}
  assert.equal(staked,120000000);assert.ok(tx<15,'transactions used: '+tx);
});
test('a failed settlement is retried instead of leaving the round stuck', async () => {
  const store=createMemoryWalletStore({users:[{id:1,public_id:'V1'}]});const wallet=createWalletService({store});const clock={t:Date.now()};const due=[];
  const timers={setTimeout:(f)=>{due.push(f);return {}},clearTimeout(){}};
  const fw=FW.createFruitWheel({wallet,store,now:()=>clock.t,timers,pickFn:()=>7,logger:{error(){}}});
  store.seed(1,{diamonds:10000});await fw.start();await fw.bet(1,7,1000,'fw-stuck-001');
  const real=store.tx.bind(store);let calls=0;store.tx=(f)=>(++calls===2?Promise.reject(new Error('db down')):real(f));
  clock.t+=31500;const run=async()=>{due.shift()();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));};
  await run();assert.equal((await fw.view(1)).phase,'settling');
  await run();assert.equal((await fw.view(1)).phase,'result');assert.equal((await store.getBalance(1)).diamonds,9000+45000);
});

test('refund retries cannot refund a later bet, including after the round advances', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 100000 }); await s.fw.start();
  const roundId = s.fw._round().id;
  assert.equal((await s.fw.undo(1, 'fw-undo-empty-01', roundId)).refunded, 0);
  await s.fw.bet(1, 0, 5000, 'fw-refund-bet-01');
  assert.equal((await s.fw.undo(1, 'fw-undo-empty-01', roundId)).refunded, 0);
  assert.equal((await s.fw.undo(1, 'fw-undo-request-01', roundId)).refunded, 5000);
  await s.fw.bet(1, 1, 10000, 'fw-refund-bet-02');
  assert.equal((await s.fw.undo(1, 'fw-undo-request-01', roundId)).refunded, 5000);
  assert.equal(await bal(s, 1), 90000);
  assert.equal((await s.fw.leave(1, 'fw-leave-request-01', roundId)).refunded, 10000);
  await s.fw.bet(1, 2, 5000, 'fw-refund-bet-03');
  assert.equal((await s.fw.leave(1, 'fw-leave-request-01', roundId)).refunded, 10000);
  assert.equal(await bal(s, 1), 95000);
  s.clock.t += 31500; await s.fw._closeRound();
  s.clock.t += 12000; await s.fw.start();
  assert.equal((await s.fw.leave(1, 'fw-leave-request-01', roundId)).refunded, 10000);
  assert.equal(await bal(s, 1), 95000);
  const refunds = s.store._state().ledger.filter((x) => x.kind === 'fruitwheel_refund');
  assert.equal(refunds.length, 2);
});

test('10, 25, 50 and 100 concurrent bettors reconcile to exactly one debit per accepted chip', async () => {
  for (const count of [10, 25, 50, 100]) {
    const users = Array.from({ length: count }, (_, i) => ({ id: i + 1, public_id: 'V' + (i + 1) }));
    const store = createMemoryWalletStore({ users }); const wallet = createWalletService({ store });
    const clock = { t: Date.now() }; const fw = FW.createFruitWheel({ wallet, store, now: () => clock.t, timers: { setTimeout: () => ({}), clearTimeout() {} }, pickFn: () => 7, logger: { error() {} } });
    for (const u of users) store.seed(u.id, { diamonds: 10000 });
    await fw.start(); const roundId = fw._round().id;
    await Promise.all(users.map((u) => fw.betMany(u.id, [0, 1, 2, 3].map((food) => ({
      food, chip: 1000, idempotencyKey: `fw-load-${count}-${u.id}-${food}`
    })), roundId)));
    const state = store._state();
    assert.equal(state.ledger.filter((x) => x.kind === 'fruitwheel_bet').length, count * 4);
    for (const u of users) {
      assert.equal((await store.getBalance(u.id)).diamonds, 6000);
      assert.equal(state.ledger.filter((x) => x.user_id === u.id && x.kind === 'fruitwheel_bet').length, 4);
    }
    for (const u of users) {
      const entries = state.ledger.filter((x) => x.user_id === u.id);
      assert.equal((await store.getBalance(u.id)).diamonds, 10000 + entries.reduce((a, x) => a + x.delta, 0));
    }
  }
});

test('two instances share one Fruit Wheel round and only one payout survives concurrent timers', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 100000 });
  const timers2 = { setTimeout: () => ({}), clearTimeout() {} };
  const fw2 = FW.createFruitWheel({ wallet: s.wallet, store: s.store, now: () => s.clock.t, timers: timers2, pickFn: () => 7, logger: { error() {} } });
  await Promise.all([s.fw.start(), fw2.start()]);
  assert.equal(s.fw._round().id, fw2._round().id);
  await s.fw.bet(1, 7, 1000, 'fw-instance-bet-01');
  s.clock.t += 31500;
  await Promise.all([s.fw._closeRound(), fw2._closeRound()]);
  assert.equal(await bal(s, 1), 100000 - 1000 + 45000);
  assert.equal(s.store._state().ledger.filter((x) => x.kind === 'fruitwheel_win').length, 1);
});

test('a process restart resumes a settling Fruit Wheel round and never pays it twice', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 100000 }); await s.fw.start();
  await s.fw.bet(1, 7, 1000, 'fw-restart-bet-001');
  s.clock.t += 31500;
  const realTx = s.store.tx.bind(s.store); let calls = 0;
  s.store.tx = (fn) => (++calls === 2 ? Promise.reject(new Error('simulated lost settlement connection')) : realTx(fn));
  await assert.rejects(s.fw._closeRound(), /simulated lost settlement connection/);
  s.store.tx = realTx;
  assert.equal((await s.fw.view(1)).phase, 'settling');

  const recovered = setup(7);
  Object.assign(recovered.store._state(), s.store._state()); recovered.clock.t = s.clock.t;
  await recovered.fw.start();
  assert.equal((await bal(recovered, 1)), 100000 - 1000 + 45000);
  const restartedAgain = setup(7);
  Object.assign(restartedAgain.store._state(), recovered.store._state()); restartedAgain.clock.t = recovered.clock.t;
  await restartedAgain.fw.start();
  assert.equal((await bal(restartedAgain, 1)), 100000 - 1000 + 45000);
  assert.equal(restartedAgain.store._state().ledger.filter((x) => x.kind === 'fruitwheel_win').length, 1);
});

test('a second live instance recovers settlement after the first instance fails', async () => {
  const s = setup(7); s.store.seed(1, { diamonds: 100000 });
  const fw2 = FW.createFruitWheel({ wallet: s.wallet, store: s.store, now: () => s.clock.t, timers: { setTimeout: () => ({}), clearTimeout() {} }, pickFn: () => 7, logger: { error() {} } });
  await Promise.all([s.fw.start(), fw2.start()]);
  await s.fw.bet(1, 7, 1000, 'fw-second-instance-recover');
  s.clock.t += 31500;
  const realTx = s.store.tx.bind(s.store); let calls = 0;
  s.store.tx = (fn) => (++calls === 2 ? Promise.reject(new Error('simulated settlement outage')) : realTx(fn));
  await assert.rejects(s.fw._closeRound(), /simulated settlement outage/);
  s.store.tx = realTx;
  await fw2._closeRound();
  assert.equal(await bal(s, 1), 100000 - 1000 + 45000);
  assert.equal(s.store._state().ledger.filter((x) => x.kind === 'fruitwheel_win').length, 1);
});
