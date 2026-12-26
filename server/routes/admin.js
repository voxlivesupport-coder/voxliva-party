'use strict';
const crypto = require('crypto');
const { wrap } = require('./adapter');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { ROLES, adminRoleOf, checkRoleAssignment } = require('../auth/permissions');
const { stepUpGuard } = require('../stepup/registry');
const db = require('../db');

const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, message, status });
const PUBLIC_USER = /^\d{8}$/;
const limit = (v, d = 50, max = 200) => Math.min(Math.max(Number.parseInt(v, 10) || d, 1), max);
const clean = (v, max = 300) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
async function audit(actor, action, target, details = {}) {
  await db.getPool().query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actor, action, target == null ? null : String(target), JSON.stringify(details)]);
}
function mountAdminRoutes(app, authService, limiting, hub, wallet) {
  const auth = requireAuth(authService);
  const writeLimit = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 90 }), req => String(req.user.id));
  const h = {
    me: async c => ({ body: { admin: { id: c.user.public_id, name: c.user.display_name, role: c.user.role } } }),
    overview: async c => {
      const p = db.getPool();
      const [users, online, rooms, gifts, revenue, sellers, families, sbip] = await Promise.all([
        p.query('SELECT count(*)::bigint total, count(*) FILTER(WHERE NOT banned)::bigint active, count(*) FILTER(WHERE banned)::bigint banned, count(*) FILTER(WHERE created_at >= date_trunc(\'day\',now()))::bigint today FROM users'),
        p.query("SELECT count(DISTINCT user_id)::bigint n FROM refresh_tokens WHERE revoked_at IS NULL AND expires_at>now() AND created_at>now()-interval '15 minutes'"),
        p.query('SELECT count(*)::bigint n FROM rooms WHERE closed_at IS NULL'),
        p.query('SELECT count(*)::bigint n, COALESCE(sum(diamonds_spent),0)::bigint diamonds FROM gift_transactions WHERE status=\'completed\''),
        p.query("SELECT COALESCE(sum(diamonds_spent),0)::bigint diamonds FROM gift_transactions WHERE status='completed' AND created_at>=date_trunc('month',now())"),
        p.query("SELECT count(*)::bigint total, count(*) FILTER(WHERE status='active')::bigint active FROM seller_accounts"),
        p.query("SELECT count(*)::bigint total FROM families WHERE status='active'"),
        p.query("SELECT count(*)::bigint total FROM sbip_memberships WHERE status='active' AND (expires_at IS NULL OR expires_at>now())")
      ]);
      return { body: { stats: { users: users.rows[0], online: online.rows[0].n, rooms: rooms.rows[0].n, gifts: gifts.rows[0], revenueDiamonds: revenue.rows[0].diamonds, sellers: sellers.rows[0], families: families.rows[0].total, sbip: sbip.rows[0].total } } };
    },
    godOfPower: async c => {
      const r = await db.getPool().query(`SELECT u.public_id AS id,u.display_name AS name,g.created_at,g.reason FROM god_of_power_grants g JOIN users u ON u.id=g.user_id ORDER BY g.created_at DESC`);
      return { body: { grants: r.rows } };
    },
    godOfPowerSet: async c => {
      const id = clean(c.body.userId, 20), action = clean(c.body.action, 20), reason = clean(c.body.reason, 300);
      if (adminRoleOf(c.user) !== 'super_admin') throw fail('forbidden','Only a Super Admin can assign or revoke God of Power',403);
      if (!reason) throw fail('reason_required','A reason is required');
      if (!PUBLIC_USER.test(id) || !['grant','revoke'].includes(action)) throw fail('invalid_input','Valid 8-digit user ID and grant/revoke action required');
      const p = db.getPool();
      const target = (await p.query('SELECT id,public_id,role FROM users WHERE public_id=$1',[id])).rows[0];
      if (!target) throw fail('not_found','User not found',404);
      if (target.id === c.user.id || target.role === 'admin') throw fail('protected_user','God of Power cannot be assigned to yourself or a platform admin',403);
      await db.withTx(async tx => {
        if (action === 'grant') await tx.query(`INSERT INTO god_of_power_grants(user_id,granted_by,reason) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET granted_by=EXCLUDED.granted_by,reason=EXCLUDED.reason,updated_at=now()`,[target.id,c.user.id,reason]);
        else await tx.query('DELETE FROM god_of_power_grants WHERE user_id=$1',[target.id]);
        await tx.query('INSERT INTO god_of_power_audit(actor_id,target_id,action,details) VALUES($1,$2,$3,$4::jsonb)',[c.user.id,target.id,'god_of_power.'+action,JSON.stringify({reason})]);
        await tx.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)',[c.user.id,'god_of_power.'+action,id,JSON.stringify({reason})]);
      });
      if (hub && typeof hub.refreshUser === 'function') { try { await hub.refreshUser(target.id); } catch (_) {} }
      return { body: { id, active: action === 'grant' } };
    },
    users: async c => {
      const q = clean(c.query.q, 80), status = clean(c.query.status, 20), lim = limit(c.query.limit), off = Math.max(Number.parseInt(c.query.offset,10)||0,0);
      const vals = []; let where = 'TRUE';
      if (q) { vals.push('%'+q.toLowerCase()+'%'); where += ` AND (lower(u.public_id) LIKE $${vals.length} OR lower(coalesce(u.username,'')) LIKE $${vals.length} OR lower(u.display_name) LIKE $${vals.length} OR lower(coalesce(u.mobile,'')) LIKE $${vals.length})`; }
      if (status === 'banned') where += ' AND u.banned=true'; else if(status==='active') where += ' AND u.banned=false'; else if(status==='dp_banned') where += ' AND u.dp_banned=true';
      vals.push(lim,off);
      const r = await db.getPool().query(`SELECT u.public_id id,u.username,u.display_name name,u.mobile,u.country_code country,u.role,u.banned,u.dp_banned,u.suspended_until,u.muted_until,u.level,u.created_at,COALESCE(w.diamonds,0) diamonds,COALESCE(w.beans,0) beans FROM users u LEFT JOIN wallets w ON w.user_id=u.id WHERE ${where} ORDER BY u.id DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`, vals);
      return { body: { users: r.rows } };
    },
    userAction: async c => {
      const action = clean(c.body.action, 30), reason = clean(c.body.reason, 300);
      let id = clean(c.params.id, 20);
      if (!/^\d{1,12}$/.test(id)) throw fail('invalid_user','Invalid user ID');
      const p = db.getPool();
      if (id.length !== 8) { // a special ID: act on the account that currently holds it
        const s = (await p.query('SELECT u.public_id FROM special_ids s JOIN users u ON u.id=s.user_id WHERE s.active AND s.number=$1',[id])).rows[0];
        if (!s) throw fail('not_found','User not found',404);
        id = s.public_id;
      }
      const target = (await p.query('SELECT id,public_id,role FROM users WHERE public_id=$1',[id])).rows[0];
      if (!target) throw fail('not_found','User not found',404);
      if (target.id === c.user.id) throw fail('self_action','You cannot apply this action to your own admin account',403);
      if (target.role === 'admin') throw fail('protected_admin','Admin accounts are protected from user moderation',403);
      let result;
      if (action === 'ban' || action === 'unban') {
        // No token revocation: authenticate() and refresh() refuse a banned account on every call, so the ban is immediate AND an unban restores the
        // account. (Revoking the tokens made an unban useless for "Create ID" accounts, whose refresh token is their only credential.)
        result = await p.query('UPDATE users SET banned=$2, updated_at=now() WHERE id=$1 RETURNING public_id,banned',[target.id,action==='ban']);
      } else if (action === 'dp_ban' || action === 'dp_unban') {
        result = await p.query(`UPDATE users SET dp_banned=$2, photo_url=CASE WHEN $2 THEN '/assets/banned-avatar.webp' WHEN photo_url='/assets/banned-avatar.webp' OR photo_url IS NULL THEN '/assets/default-avatar.webp' ELSE photo_url END, updated_at=now() WHERE id=$1 RETURNING public_id,dp_banned`,[target.id,action==='dp_ban']);
      } else if (action === 'mute' || action === 'unmute') {
        const mins = Math.min(Math.max(Number(c.body.minutes)||60,1),10080);
        // A mute is a chat/voice restriction, NOT a logout. The live sockets are refreshed below (hub.refreshUser); sessions stay valid.
        result = await p.query("UPDATE users SET muted_until=CASE WHEN $2 THEN now()+($3||' minutes')::interval ELSE NULL END,updated_at=now() WHERE id=$1 RETURNING public_id,muted_until",[target.id,action==='mute',String(mins)]);
      } else if (action === 'suspend' || action === 'unsuspend') {
        const hours = Math.min(Math.max(Number(c.body.hours)||24,1),8760);
        result = await p.query("UPDATE users SET suspended_until=CASE WHEN $2 THEN now()+($3||' hours')::interval ELSE NULL END,updated_at=now() WHERE id=$1 RETURNING public_id,suspended_until",[target.id,action==='suspend',String(hours)]);
      } else if (action === 'force_logout') {
        result = await p.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[target.id]);
        result = { rows: [{ public_id: id, revokedSessions: result.rowCount }] };
      } else throw fail('invalid_action','Unsupported user action');
      // ban / suspend / force_logout: authenticate() now fails for that user, so revalidateAll drops their sockets at once.
      if (['ban','suspend'].includes(action) && hub && typeof hub.evictUser === 'function') await hub.evictUser(target.id);
      if (['ban','suspend','force_logout'].includes(action) && hub) await hub.revalidateAll();
      // mute / unmute: keep the session, refresh the live socket + room presence so the restriction applies (or ends) immediately.
      if (['mute','unmute'].includes(action) && hub && typeof hub.refreshUser === 'function') { try { await hub.refreshUser(target.id); } catch (_) { /* saved in the DB; applies on the next connect */ } }
      // DP ban / unban: the user's card in the live room (seat, member list, host card) changes at once - only that user's.
      if ((action === 'dp_ban' || action === 'dp_unban') && hub && typeof hub.userUpdated === 'function') { try { await hub.userUpdated(target.id); } catch (_) { /* the DB change is already saved; the room refreshes on the next join */ } }
      await audit(c.user.id, 'user.'+action, id, { reason, result: result.rows[0] });
      return { body: { action, result: result.rows[0] } };
    },
    rooms: async c => {
      const r = await db.getPool().query(`SELECT r.public_id id,r.name,r.announcement,r.is_locked,r.closed_at,r.created_at,u.public_id owner_id,u.display_name owner_name,(SELECT count(*) FROM room_seats s WHERE s.room_id=r.id AND s.user_id IS NOT NULL)::int seated FROM rooms r JOIN users u ON u.id=r.owner_id ORDER BY r.id DESC LIMIT $1`,[limit(c.query.limit)]);
      return { body: { rooms: r.rows } };
    },
    roomAction: async c => {
      const id=clean(c.params.id,20), action=clean(c.body.action,20); const p=db.getPool();
      const room=(await p.query('SELECT id,public_id FROM rooms WHERE public_id=$1',[id])).rows[0]; if(!room) throw fail('not_found','Room not found',404);
      let out;
      if(action==='close') { if (hub) { await hub.adminCloseRoom(id); out=await p.query('SELECT public_id,closed_at FROM rooms WHERE id=$1',[room.id]); } else { out=await p.query('UPDATE rooms SET closed_at=COALESCE(closed_at,now()),updated_at=now() WHERE id=$1 RETURNING public_id,closed_at',[room.id]); await p.query('UPDATE room_seats SET user_id=NULL WHERE room_id=$1',[room.id]); } }
      else if(action==='reopen') { try { out=await p.query('UPDATE rooms SET closed_at=NULL,updated_at=now() WHERE id=$1 RETURNING public_id,closed_at',[room.id]); } catch (e) { if (e && e.code === '23505') throw fail('owner_has_open_room','The owner already has another open room',409); throw e; } }
      else if(action==='lock'||action==='unlock') out=await p.query('UPDATE rooms SET is_locked=$2,updated_at=now() WHERE id=$1 RETURNING public_id,is_locked',[room.id,action==='lock']);
      else throw fail('invalid_action','Unsupported room action');
      await audit(c.user.id,'room.'+action,id,{}); return { body: { result: out.rows[0] } };
    },
    sellers: async c => {
      const r=await db.getPool().query(`SELECT s.id,s.status,s.commission_bps,s.total_sales,s.total_commission,s.created_at,u.public_id user_id,u.display_name name,u.mobile FROM seller_accounts s JOIN users u ON u.id=s.user_id ORDER BY s.id DESC LIMIT $1`,[limit(c.query.limit)]);
      return { body:{ sellers:r.rows } };
    },
    sellerCreate: async c => {
      const id=clean(c.body.userId,20); if(!/^\d{8}$/.test(id)) throw fail('invalid_user','Enter a valid 8-digit user ID');
      const p=db.getPool(); const u=(await p.query('SELECT id,public_id FROM users WHERE public_id=$1',[id])).rows[0]; if(!u) throw fail('not_found','User not found',404);
      const commission=Math.min(Math.max(Number(c.body.commissionBps)||500,0),5000);
      const r=await p.query('INSERT INTO seller_accounts(user_id,commission_bps,status) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET commission_bps=EXCLUDED.commission_bps,updated_at=now() RETURNING *',[u.id,commission,'pending']);
      await audit(c.user.id,'seller.create',id,{commissionBps:commission}); return { status:201,body:{seller:r.rows[0]} };
    },
    sellerAction: async c => {
      const sid=Number(c.params.id), action=clean(c.body.action,20); if(!Number.isSafeInteger(sid)||sid<1) throw fail('invalid_seller','Invalid seller ID');
      const status={approve:'active',suspend:'suspended',reject:'rejected',pending:'pending'}[action]; if(!status) throw fail('invalid_action','Unsupported seller action');
      const r=await db.getPool().query('UPDATE seller_accounts SET status=$2,updated_at=now() WHERE id=$1 RETURNING *',[sid,status]); if(!r.rowCount) throw fail('not_found','Seller not found',404);
      // The seller frame + tag follow an approved legacy seller and go away again when the request is rejected.
      try { const perks=require('../seller/sellerPerks'); if(action==='approve') await perks.grant(db.getPool(),r.rows[0].user_id,c.user.id); else if(action==='reject') await perks.revoke(db.getPool(),r.rows[0].user_id,c.user.id); } catch(_) { /* perks are best-effort here; the status change is already saved */ }
      await audit(c.user.id,'seller.'+action,String(sid),{}); return {body:{seller:r.rows[0]}};
    },
    sellerSales: async c => { const sid=Number(c.params.id); if(!Number.isSafeInteger(sid)||sid<1) throw fail('invalid_seller','Invalid seller ID'); const r=await db.getPool().query(`SELECT ss.id,ss.buyer_user_id,u.public_id buyer_id,u.display_name buyer_name,ss.diamonds,ss.amount_minor,ss.commission_minor,ss.reference,ss.status,ss.created_at FROM seller_sales ss LEFT JOIN users u ON u.id=ss.buyer_user_id WHERE ss.seller_id=$1 ORDER BY ss.id DESC LIMIT 100`,[sid]); return {body:{sales:r.rows}}; },
    sellerRecordSale: async c => {
      const sid=Number(c.params.id), buyerId=clean(c.body.buyerId,20), diamonds=Number(c.body.diamonds), amountMinor=Number(c.body.amountMinor), reference=clean(c.body.reference,100), reason=clean(c.body.reason,300);
      if(!Number.isSafeInteger(sid)||sid<1||!/^\d{8}$/.test(buyerId)||!Number.isSafeInteger(diamonds)||diamonds<1||diamonds>1e12||!Number.isSafeInteger(amountMinor)||amountMinor<1||!reference||reason.length<3||c.body.paymentVerified!==true) throw fail('invalid_sale','Seller, buyer, diamond amount, payment amount, unique reference, verified payment and reason are required');
      const out=await db.withTx(async tx=>{
        const seller=(await tx.query('SELECT id,user_id,status,commission_bps FROM seller_accounts WHERE id=$1 FOR UPDATE',[sid])).rows[0]; if(!seller||seller.status!=='active') throw fail('seller_inactive','Seller is not active',409);
        const buyer=(await tx.query('SELECT id,public_id FROM users WHERE public_id=$1 AND banned=false FOR UPDATE',[buyerId])).rows[0]; if(!buyer) throw fail('not_found','Buyer not found or banned',404);
        const duplicate=(await tx.query('SELECT id FROM seller_sales WHERE reference=$1',[reference])).rows[0]; if(duplicate) throw fail('duplicate_reference','This payment reference has already been recorded',409);
        await tx.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[buyer.id]);
        const w=(await tx.query('SELECT diamonds FROM wallets WHERE user_id=$1 FOR UPDATE',[buyer.id])).rows[0]; const balance=Number(w.diamonds)+diamonds; if(!Number.isSafeInteger(balance)) throw fail('amount_overflow','Wallet amount exceeds supported range');
        const commission=Math.floor(amountMinor*Number(seller.commission_bps)/10000);
        await tx.query('UPDATE wallets SET diamonds=$2,updated_at=now() WHERE user_id=$1',[buyer.id,balance]);
        await tx.query("INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,ref_id,idempotency_key,meta) VALUES($1,'diamonds',$2,$3,'seller_topup','seller_sale',$4,$5,$6::jsonb)",[buyer.id,diamonds,balance,reference,'seller-sale:'+reference,JSON.stringify({sellerId:sid,reason,amountMinor})]);
        const sale=(await tx.query("INSERT INTO seller_sales(seller_id,buyer_user_id,diamonds,amount_minor,commission_minor,reference) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[sid,buyer.id,diamonds,amountMinor,commission,reference])).rows[0];
        await tx.query('UPDATE seller_accounts SET total_sales=total_sales+$2,total_commission=total_commission+$3,updated_at=now() WHERE id=$1',[sid,diamonds,commission]);
        await tx.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)',[c.user.id,'seller.sale',reference,JSON.stringify({sellerId:sid,buyerId,diamonds,amountMinor,commission,reason})]);
        return {sale,balance:{diamonds:balance}};
      });
      return {status:201,body:out};
    },
    families: async c => { const r=await db.getPool().query(`SELECT f.id,f.public_id,f.name,f.status,f.created_at,u.public_id owner_id,u.display_name owner_name,(SELECT count(*) FROM family_members m WHERE m.family_id=f.id)::int members FROM families f JOIN users u ON u.id=f.owner_user_id ORDER BY f.id DESC LIMIT $1`,[limit(c.query.limit)]); return {body:{families:r.rows}}; },
    familyCreate: async c => {
      const name=clean(c.body.name,60), owner=clean(c.body.ownerId,20); if(name.length<2||!/^\d{8}$/.test(owner)) throw fail('invalid_input','Family name and valid owner ID are required');
      const p=db.getPool(); const u=(await p.query('SELECT id FROM users WHERE public_id=$1',[owner])).rows[0]; if(!u) throw fail('not_found','Owner not found',404);
      const publicId=String(crypto.randomInt(10000000,100000000));
      const f=await db.withTx(async tx=>{const row=(await tx.query('INSERT INTO families(public_id,name,owner_user_id) VALUES($1,$2,$3) RETURNING *',[publicId,name,u.id])).rows[0]; await tx.query("INSERT INTO family_members(family_id,user_id,role) VALUES($1,$2,'owner')",[row.id,u.id]); return row;});
      await audit(c.user.id,'family.create',f.public_id,{name}); return {status:201,body:{family:f}};
    },
    familyAction: async c => { const id=Number(c.params.id),action=clean(c.body.action,20); if(!Number.isSafeInteger(id)||id<1) throw fail('invalid_family','Invalid family ID'); const status={suspend:'suspended',activate:'active',close:'closed'}[action]; if(!status) throw fail('invalid_action','Unsupported family action'); const r=await db.getPool().query('UPDATE families SET status=$2,updated_at=now() WHERE id=$1 RETURNING *',[id,status]); if(!r.rowCount) throw fail('not_found','Family not found',404); await audit(c.user.id,'family.'+action,String(id),{}); return {body:{family:r.rows[0]}}; },
    sbip: async c => { const r=await db.getPool().query(`SELECT s.level,s.status,s.starts_at,s.expires_at,u.public_id user_id,u.display_name name FROM sbip_memberships s JOIN users u ON u.id=s.user_id ORDER BY s.updated_at DESC LIMIT $1`,[limit(c.query.limit)]); return {body:{members:r.rows}}; },
    sbipSet: async c => { const id=clean(c.body.userId,20),level=Number(c.body.level),status=clean(c.body.status||'active',20),days=Math.min(Math.max(Number(c.body.days)||30,1),3650); if(!/^\d{8}$/.test(id)||!Number.isInteger(level)||level<1||level>10||!['active','expired','revoked'].includes(status)) throw fail('invalid_input','Valid user ID, level 1-10 and status required'); const p=db.getPool(); const u=(await p.query('SELECT id FROM users WHERE public_id=$1',[id])).rows[0]; if(!u) throw fail('not_found','User not found',404); const r=await p.query("INSERT INTO sbip_memberships(user_id,level,status,starts_at,expires_at) VALUES($1,$2,$3,now(),CASE WHEN $3='active' THEN now()+($4||' days')::interval ELSE now() END) ON CONFLICT(user_id) DO UPDATE SET level=EXCLUDED.level,status=EXCLUDED.status,starts_at=now(),expires_at=EXCLUDED.expires_at,updated_at=now() RETURNING *",[u.id,level,status,String(days)]); await audit(c.user.id,'sbip.set',id,{level,status,days}); return {body:{membership:r.rows[0]}}; },
    tags: async c => { const r=await db.getPool().query(`SELECT t.tag,t.granted_at,u.public_id user_id,u.display_name name FROM user_tags t JOIN users u ON u.id=t.user_id ORDER BY t.granted_at DESC LIMIT $1`,[limit(c.query.limit)]); return {body:{tags:r.rows}}; },
    tagSet: async c => { const id=clean(c.body.userId,20),tag=clean(c.body.tag,20),action=clean(c.body.action||'grant',10); if(!/^\d{8}$/.test(id)||!['admin','seller'].includes(tag)||!['grant','revoke'].includes(action)) throw fail('invalid_input','Valid 8-digit user ID, tag (admin|seller) and action (grant|revoke) required'); const p=db.getPool(); const u=(await p.query('SELECT id,display_name FROM users WHERE public_id=$1',[id])).rows[0]; if(!u) throw fail('not_found','User not found',404); if(action==='grant') await p.query('INSERT INTO user_tags(user_id,tag,granted_by) VALUES($1,$2,$3) ON CONFLICT(user_id,tag) DO NOTHING',[u.id,tag,c.user.id]); else await p.query('DELETE FROM user_tags WHERE user_id=$1 AND tag=$2',[u.id,tag]); await audit(c.user.id,'tag.'+action,id,{tag}); return {body:{ok:true,userId:id,name:u.display_name,tag,action}}; },
    notices: async c => { const r=await db.getPool().query('SELECT id,title,body,audience,created_at FROM admin_notices ORDER BY id DESC LIMIT 50'); return {body:{notices:r.rows}}; },
    noticeCreate: async c => { const title=clean(c.body.title,100),body=clean(c.body.body,2000),audience=clean(c.body.audience||'all',20); if(!title||!body||!['all','online','vip'].includes(audience)) throw fail('invalid_input','Title, message and valid audience required'); const r=await db.getPool().query('INSERT INTO admin_notices(title,body,audience,created_by) VALUES($1,$2,$3,$4) RETURNING *',[title,body,audience,c.user.id]); await audit(c.user.id,'notice.create',r.rows[0].id,{audience}); return {status:201,body:{notice:r.rows[0],delivery:'stored_for_app_integration'}}; },
    audit: async c => { const r=await db.getPool().query(`SELECT a.id,a.action,a.target,a.details,a.created_at,u.public_id admin_id,u.display_name admin_name FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT $1`,[limit(c.query.limit)]); return {body:{logs:r.rows}}; },
    userDetail: async c => {
      const id = clean(c.params.id, 20); if (!PUBLIC_USER.test(id)) throw fail('invalid_user', 'Invalid user ID');
      const p = db.getPool();
      const row = (await p.query('SELECT id, public_id, username, display_name, mobile, country_code, role, level, photo_url, banned, dp_banned, suspended_until, muted_until, created_at FROM users WHERE public_id=$1', [id])).rows[0];
      if (!row) throw fail('not_found', 'User not found', 404);
      const { id: internalId, ...user } = row;   // the internal numeric id never leaves the server
      const [w, rooms, sessions] = await Promise.all([
        p.query('SELECT diamonds, beans FROM wallets WHERE user_id=$1', [internalId]),
        p.query('SELECT public_id, name, closed_at, is_locked FROM rooms WHERE owner_id=$1 ORDER BY id DESC LIMIT 5', [internalId]),
        p.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now()', [internalId])
      ]);
      const wr = w.rows[0] || {};
      return { body: { user, wallet: { diamonds: Number(wr.diamonds) || 0, beans: Number(wr.beans) || 0 }, rooms: rooms.rows || [], activeSessions: Number((sessions.rows[0] || {}).n) || 0 } };
    },
    walletOf: async c => {
      const id = clean(c.params.id, 20); if (!PUBLIC_USER.test(id)) throw fail('invalid_user', 'Invalid user ID');
      const p = db.getPool(); const u = (await p.query('SELECT id, public_id, display_name FROM users WHERE public_id=$1', [id])).rows[0];
      if (!u) throw fail('not_found', 'User not found', 404);
      const [w, ledger] = await Promise.all([
        p.query('SELECT diamonds, beans FROM wallets WHERE user_id=$1', [u.id]),
        p.query('SELECT id, currency, delta, balance_after, kind, ref_type, ref_id, meta, created_at FROM wallet_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT $2', [u.id, limit(c.query.limit, 50, 200)])
      ]);
      const wr = w.rows[0] || {};
      return { body: { user: { id: u.public_id, name: u.display_name }, balance: { diamonds: Number(wr.diamonds) || 0, beans: Number(wr.beans) || 0 }, ledger: ledger.rows } };
    },
    // The ONLY way an admin changes a balance: through the wallet service (row lock, ledger row, audit row in ONE transaction; reason required; never negative).
    walletAdjust: async c => {
      if (!wallet) throw fail('wallet_unavailable', 'Wallet service is not available', 503);
      const id = clean(c.body.userId, 20); if (!PUBLIC_USER.test(id)) throw fail('invalid_user', 'Enter a valid 8-digit user ID');
      const target = (await db.getPool().query('SELECT id, public_id FROM users WHERE public_id=$1', [id])).rows[0];
      if (!target) throw fail('not_found', 'User not found', 404);
      const key = c.body.idempotencyKey == null || c.body.idempotencyKey === '' ? undefined : String(c.body.idempotencyKey);
      let r;
      try { r = await wallet.adminAdjust({ adminId: c.user.id, userId: target.id, currency: clean(c.body.currency, 20), delta: Number(c.body.delta), reason: clean(c.body.reason, 200), idempotencyKey: key }); }
      catch (e) { if (e && e.code && !e.status) e.status = 400; throw e; }
      if (!r.replayed && hub && typeof hub.pushWallet === 'function') hub.pushWallet(target.id);   // the user's open app re-reads the server balance
      return { body: { replayed: !!r.replayed, balance: r.balance } };
    },
    // Staff management. Super Admin only (permission staff.manage = wildcard role). The role change and its audit row commit together.
    staffList: async c => {
      const r = await db.getPool().query("SELECT public_id id, display_name name, admin_role, created_at FROM users WHERE role='admin' ORDER BY id");
      return { body: { roles: ROLES, staff: r.rows.map(x => ({ id: x.id, name: x.name, adminRole: x.admin_role || 'super_admin', created_at: x.created_at })) } };
    },
    staffSetRole: async c => {
      const id = clean(c.params.id, 20), newRole = clean(c.body.role, 30), reason = clean(c.body.reason, 300);
      if (!PUBLIC_USER.test(id)) throw fail('invalid_user', 'Invalid user ID');
      if (!reason) throw fail('reason_required', 'A reason is required');
      const out = await db.withTx(async tx => {
        const t = (await tx.query('SELECT id, public_id, role, admin_role FROM users WHERE public_id=$1 FOR UPDATE', [id])).rows[0];
        if (!t) throw fail('not_found', 'User not found', 404);
        const chk = checkRoleAssignment(c.user, t, newRole);
        if (!chk.ok) throw fail(chk.code, chk.message, 403);
        const before = adminRoleOf(t);
        // Never leave the system without a Super Admin.
        if (before === 'super_admin' && newRole !== 'super_admin') {
          const n = (await tx.query("SELECT count(*)::int n FROM users WHERE role='admin' AND (admin_role IS NULL OR admin_role='super_admin')")).rows[0].n;
          if (n <= 1) throw fail('last_super_admin', 'Cannot remove the last Super Admin', 409);
        }
        if (newRole === 'none') await tx.query("UPDATE users SET role='user', admin_role=NULL, updated_at=now() WHERE id=$1", [t.id]);
        else await tx.query("UPDATE users SET role='admin', admin_role=$2, updated_at=now() WHERE id=$1", [t.id, newRole]);
        // Immediately end the target's sessions so the new (possibly lower) privilege applies on the next sign-in.
        await tx.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [t.id]);
        await tx.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [c.user.id, 'staff.set_role', id, JSON.stringify({ from: before, to: newRole, reason })]);
        return { id, from: before, to: newRole };
      });
      if (hub && typeof hub.revalidateAll === 'function') await hub.revalidateAll();
      return { body: out };
    },
    giftTransactions: async c => {
      const vals = []; let where = 'TRUE';
      const sender = clean(c.query.sender, 20), receiver = clean(c.query.receiver, 20), room = clean(c.query.room, 20);
      if (sender) { if (!PUBLIC_USER.test(sender)) throw fail('invalid_user', 'Invalid sender ID'); vals.push(sender); where += ` AND s.public_id=$${vals.length}`; }
      if (receiver) { if (!PUBLIC_USER.test(receiver)) throw fail('invalid_user', 'Invalid receiver ID'); vals.push(receiver); where += ` AND r.public_id=$${vals.length}`; }
      if (room) { if (!/^\d{4,12}$/.test(room)) throw fail('invalid_room', 'Invalid room ID'); vals.push(room); where += ` AND rm.public_id=$${vals.length}`; }
      vals.push(limit(c.query.limit, 50, 200));
      const rows = await db.getPool().query(`SELECT g.id::text AS id, g.gift_id, gc.name AS gift_name, g.quantity, g.diamonds_spent, g.beans_awarded, g.status, g.created_at, s.public_id AS sender_id, s.display_name AS sender_name, r.public_id AS receiver_id, r.display_name AS receiver_name, rm.public_id AS room_id FROM gift_transactions g JOIN users s ON s.id=g.sender_id JOIN users r ON r.id=g.receiver_id LEFT JOIN gifts_catalog gc ON gc.id=g.gift_id LEFT JOIN rooms rm ON rm.id=g.room_id WHERE ${where} ORDER BY g.created_at DESC, g.id DESC LIMIT $${vals.length}`, vals);
      return { body: { transactions: rows.rows } };
    },
    // Availability only: transaction history and the ledger are never modified. A disabled gift is refused by the wallet service on the next send.
    giftAction: async c => {
      const id = clean(c.params.id, 60), action = clean(c.body.action, 20), reason = clean(c.body.reason, 300);
      if (!['enable', 'disable'].includes(action)) throw fail('invalid_action', 'Unsupported gift action');
      const r = await db.getPool().query('UPDATE gifts_catalog SET active=$2 WHERE id=$1 RETURNING id,name,category,diamond_cost,bean_reward,active', [id, action === 'enable']);
      if (!r.rowCount) throw fail('not_found', 'Gift not found', 404);
      await audit(c.user.id, 'gift.' + action, id, { reason });
      if (hub && typeof hub.broadcastGifts === 'function') hub.broadcastGifts();
      return { body: { gift: r.rows[0] } };
    },
    gifts: async c => { const r=await db.getPool().query('SELECT id,name,category,diamond_cost,bean_reward,active,is_custom FROM gifts_catalog WHERE deleted_at IS NULL ORDER BY category,name'); return {body:{gifts:r.rows}}; },
    giftSave: async c => { const id=clean(c.body.id,60),name=clean(c.body.name,80),category=clean(c.body.category||'gifts',40),cost=Number(c.body.diamondCost),reward=Number(c.body.beanReward)||0; if(!id||!name||!Number.isSafeInteger(cost)||cost<1||!Number.isSafeInteger(reward)||reward<0) throw fail('invalid_input','Gift ID, name, valid cost and reward required'); const r=await db.getPool().query('INSERT INTO gifts_catalog(id,name,category,diamond_cost,bean_reward,active) VALUES($1,$2,$3,$4,$5,true) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,category=EXCLUDED.category,diamond_cost=EXCLUDED.diamond_cost,bean_reward=EXCLUDED.bean_reward RETURNING *',[id,name,category,cost,reward]); await audit(c.user.id,'gift.save',id,{cost,reward}); return {body:{gift:r.rows[0]}}; }
  };
  // Every admin route is enforced server-side by a named permission (see server/auth/permissions.js). A fn without a PERM entry is a startup error, not an open route.
  const PERM={godOfPower:'users.read',godOfPowerSet:'users.moderate',me:'admin.access',overview:'stats.read',users:'users.read',userAction:'users.moderate',rooms:'rooms.read',roomAction:'rooms.moderate',sellers:'sellers.read',sellerCreate:'sellers.manage',sellerAction:'sellers.manage',sellerSales:'sellers.read',sellerRecordSale:'finance.write',families:'families.read',familyCreate:'families.manage',familyAction:'families.manage',sbip:'sbip.read',tags:'tags.read',tagSet:'tags.manage',sbipSet:'sbip.manage',notices:'notices.read',noticeCreate:'notices.manage',audit:'audit.read',gifts:'gifts.read',giftSave:'gifts.manage',giftAction:'gifts.manage',giftTransactions:'gifts.read',userDetail:'users.read',walletOf:'wallet.read',walletAdjust:'wallet.adjust',staffList:'staff.manage',staffSetRole:'staff.manage'};
  const STEP_UP=new Set(['walletAdjust','staffSetRole','godOfPowerSet']);   // money / privilege changes need a fresh authenticator code when REQUIRE_ADMIN_TOTP=true
  const bind=(method,path,fn)=>{ if(!PERM[fn]) throw new Error('admin route without permission: '+fn); app[method](path,auth,requirePermission(PERM[fn]),...(STEP_UP.has(fn)?[stepUpGuard]:[]),...(method==='post'?[writeLimit]:[]),wrap(h[fn])); };
  bind('get','/api/admin/god-of-power','godOfPower'); bind('post','/api/admin/god-of-power','godOfPowerSet');
  bind('get','/api/admin/me','me'); bind('get','/api/admin/overview','overview'); bind('get','/api/admin/users','users'); bind('post','/api/admin/users/:id/action','userAction');
  bind('get','/api/admin/rooms','rooms'); bind('post','/api/admin/rooms/:id/action','roomAction');
  bind('get','/api/admin/sellers','sellers'); bind('post','/api/admin/sellers','sellerCreate'); bind('post','/api/admin/sellers/:id/action','sellerAction'); bind('get','/api/admin/sellers/:id/sales','sellerSales'); bind('post','/api/admin/sellers/:id/sales','sellerRecordSale');
  bind('get','/api/admin/families','families'); bind('post','/api/admin/families','familyCreate'); bind('post','/api/admin/families/:id/action','familyAction');
  bind('get','/api/admin/tags','tags'); bind('post','/api/admin/tags','tagSet'); bind('get','/api/admin/sbip','sbip'); bind('post','/api/admin/sbip','sbipSet');
  bind('get','/api/admin/notices','notices'); bind('post','/api/admin/notices','noticeCreate'); bind('get','/api/admin/audit','audit');
  bind('get','/api/admin/gifts','gifts'); bind('post','/api/admin/gifts','giftSave'); bind('post','/api/admin/gifts/:id/action','giftAction'); bind('get','/api/admin/gift-transactions','giftTransactions');
  bind('get','/api/admin/staff','staffList'); bind('post','/api/admin/staff/:id/role','staffSetRole');
  bind('get','/api/admin/users/:id','userDetail'); bind('get','/api/admin/wallet/:id','walletOf'); bind('post','/api/admin/wallet/adjust','walletAdjust');
}
module.exports={mountAdminRoutes};
