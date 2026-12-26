'use strict';
// Real PostgreSQL seat-race test. Creates retained test users/room in a disposable database.
const verifyUrl = process.env.VOX_SEAT_TEST_DATABASE_URL || '';
if (!verifyUrl) { console.error('Set VOX_SEAT_TEST_DATABASE_URL to a disposable database whose name contains test or verify.'); process.exit(2); }
let dbName = '';
try { dbName = new URL(verifyUrl).pathname.replace(/^\//, '').split('?')[0]; } catch (_) {}
if (!/(test|verify)/i.test(dbName)) { console.error('Refusing: database name must contain test or verify.'); process.exit(2); }
process.env.DATABASE_URL = verifyUrl;
process.env.AUTO_MIGRATE = 'false';
const crypto = require('crypto');
const db = require('../server/db');
const { migrate } = require('./migrate');
const store = require('../server/rooms/pgRoomStore');
const { createRoomService } = require('../server/services/roomService');
const rooms = createRoomService({ store });

(async () => {
  try {
    await migrate(db.getPool());
    const ids = Array.from({ length: 3 }, () => String(crypto.randomInt(10000000, 99999999)));
    const users = [];
    for (let i = 0; i < ids.length; i++) users.push((await db.getPool().query("INSERT INTO users(public_id,display_name,role) VALUES($1,$2,$3) RETURNING *", [ids[i], '[SEAT TEST ' + i + ']', i === 0 ? 'admin' : 'user'])).rows[0]);
    const { room } = await rooms.createRoom(users[0], { name: 'Seat concurrency test' });
    const race = await Promise.allSettled([rooms.takeSeat(users[1], room, 0), rooms.takeSeat(users[2], room, 0)]);
    const won = race.filter((r) => r.status === 'fulfilled').length;
    const lost = race.filter((r) => r.status === 'rejected' && r.reason && r.reason.code === 'seat_taken').length;
    const snapshot = await rooms.snapshot(room.public_id);
    const occupied = snapshot.seats.filter((s) => s.user_id != null);
    if (won !== 1 || lost !== 1 || occupied.length !== 1 || occupied[0].seat_index !== 0) throw new Error(`same-seat race failed: won=${won}, lost=${lost}, occupied=${occupied.length}`);

    await rooms.closeRoom(users[0], room.public_id);
    const afterClose = await store.getSeats(room.id);
    if (afterClose.some((s) => s.user_id != null)) throw new Error('room close left an occupied seat');
    console.log(JSON.stringify({ status: 'VERIFIED', database: dbName, roomPublicId: room.public_id, sameSeatRequests: 2, winners: won, losers: lost, seatsAfterClose: afterClose.filter((s) => s.user_id != null).length }, null, 2));
  } catch (e) { console.error('SEAT_CONCURRENCY_FAILED:', e.message); process.exitCode = 1; }
  finally { await db.close(); }
})();
