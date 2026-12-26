'use strict';
const { getPool, withTx } = require('../db');
const DIAMONDS_PER_UNIT = 10000n; // 100 BDT/INR units = 1,000,000 diamonds; 1 unit = 10,000 diamonds.
const DEFAULTS = [20000000n,40000000n,120000000n,240000000n,480000000n,960000000n,1920000000n,3840000000n];
const fail = (code, message, status=400) => Object.assign(new Error(message), {code,message,status});
const publicId = v => /^\d{8}$/.test(String(v||''));
const color = v => /^#[0-9a-f]{6}$/i.test(String(v||''));

function createSipService({ pool = getPool, now = () => new Date(), onChanged = async () => {} } = {}) {
  async function config(client = pool()) {
    const [s,l] = await Promise.all([
      client.query('SELECT enabled,validity_days,renewal_policy FROM sip_settings WHERE singleton=TRUE'),
      client.query('SELECT level,enabled,threshold_diamonds::text,tag_name,username_color,animation_enabled,badge_asset FROM sip_levels ORDER BY level')
    ]);
    return { settings: s.rows[0] || {enabled:true,validity_days:30,renewal_policy:'manual'}, levels: l.rows };
  }
  async function totals(userId, client = pool()) {
    const r = await client.query(`SELECT
      (COALESCE((SELECT SUM(eligibility_diamonds) FROM sip_recharge_ledger WHERE user_id=$1),0)-COALESCE((SELECT SUM(amount_units*10000) FROM sip_recharge_refunds WHERE user_id=$1),0))::text AS eligible_diamonds,
      (COALESCE((SELECT SUM(amount_units) FROM sip_recharge_ledger WHERE user_id=$1 AND source_type='seller'),0)-COALESCE((SELECT SUM(amount_units) FROM sip_recharge_refunds WHERE user_id=$1 AND source_type='seller'),0))::text AS seller_amount,
      (COALESCE((SELECT SUM(amount_units) FROM sip_recharge_ledger WHERE user_id=$1 AND source_type='online'),0)-COALESCE((SELECT SUM(amount_units) FROM sip_recharge_refunds WHERE user_id=$1 AND source_type='online'),0))::text AS online_amount,
      (SELECT COUNT(*)::int FROM sip_recharge_ledger WHERE user_id=$1) AS transactions`, [userId]);
    const x=r.rows[0]; return { eligibleDiamonds: BigInt(x.eligible_diamonds), sellerAmount: BigInt(x.seller_amount), onlineAmount: BigInt(x.online_amount), transactions:Number(x.transactions)||0 };
  }
  async function recordRecharge({ userId, sourceType, sourceId, diamonds, amountUnits }) {
    if (!['seller','online'].includes(sourceType) || !/^\d+$/.test(String(sourceId)) || BigInt(diamonds)<=0n || BigInt(amountUnits)<=0n) throw fail('invalid_sip_source','Invalid verified recharge reference');
    const p=pool();
    await p.query(`INSERT INTO sip_recharge_ledger(user_id,source_type,source_id,diamonds_delta,amount_units,eligibility_diamonds)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(source_type,source_id) DO NOTHING`,[userId,sourceType,String(sourceId),String(diamonds),String(amountUnits),String(BigInt(amountUnits)*DIAMONDS_PER_UNIT)]);
    const result=await recalculate(userId, { reason: sourceType+'_recharge', allowRenewal:true });
    try { await onChanged(userId, result); } catch (_) { /* membership is committed; live refresh is best-effort */ }
    return result;
  }
  async function syncUserSources(userId) {
    const p=pool();
    await p.query(`INSERT INTO sip_recharge_ledger(user_id,source_type,source_id,diamonds_delta,amount_units,eligibility_diamonds,created_at) SELECT target_user_id,'seller',id::text,diamonds,amount_bdt,amount_bdt*10000,created_at FROM seller_recharges WHERE target_user_id=$1 ON CONFLICT(source_type,source_id) DO NOTHING`,[userId]);
    await p.query(`INSERT INTO sip_recharge_ledger(user_id,source_type,source_id,diamonds_delta,amount_units,eligibility_diamonds,created_at) SELECT user_id,'online',id::text,diamonds,amount_inr,amount_inr*10000,COALESCE(reviewed_at,created_at) FROM recharge_requests WHERE user_id=$1 AND status='approved' AND diamonds IS NOT NULL ON CONFLICT(source_type,source_id) DO NOTHING`,[userId]);
  }
  async function recalculate(userId, { reason='recalculated', actorId=null, allowRenewal=false } = {}) {
    return withTx(async c => {
      // Serialize membership changes per user; recharge ledger rows are append-only and source-unique.
      await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [BigInt(userId)]);
      const settings=(await c.query('SELECT enabled,validity_days,renewal_policy FROM sip_settings WHERE singleton=TRUE')).rows[0] || {enabled:true,validity_days:30,renewal_policy:'manual'};
      const [sum,levels,curRes]=await Promise.all([
        c.query(`SELECT (COALESCE((SELECT SUM(eligibility_diamonds) FROM sip_recharge_ledger WHERE user_id=$1),0)-COALESCE((SELECT SUM(amount_units*10000) FROM sip_recharge_refunds WHERE user_id=$1),0))::text total`,[userId]),
        c.query('SELECT level,enabled,threshold_diamonds::text FROM sip_levels ORDER BY level'),
        c.query('SELECT * FROM sip_memberships WHERE user_id=$1 FOR UPDATE',[userId])
      ]);
      const eligible=netEligible(sum.rows[0].total), current=curRes.rows[0]||null;
      const activeLevels=levels.rows.filter(x=>x.enabled).map(x=>({...x,threshold:BigInt(x.threshold_diamonds)}));
      const next= settings.enabled ? activeLevels.filter(x=>eligible>=x.threshold).pop() : null;
      const nowDate=now();
      const currentEnabled=!current || levels.rows.some(x=>Number(x.level)===Number(current.level)&&x.enabled);
      const stillActive=settings.enabled && currentEnabled && current && current.status==='active' && new Date(current.expires_at)>nowDate;
      let action='recalculated', level=null, expiresAt=null;
      if (stillActive && current) {
        // Never silently extend the 30-day tag. A higher threshold can upgrade during the existing validity window.
        const currentLevel=Number(current.level);
        if (next && next.level>currentLevel) { level=next.level; expiresAt=current.expires_at; action='upgraded'; }
        else if (next && next.level<currentLevel) { level=next.level; expiresAt=current.expires_at; action='recalculated'; }
        else if (!next) { level=null; action='expired'; }
        else { level=currentLevel; expiresAt=current.expires_at; }
      } else if (current && (current.status==='expired' || new Date(current.expires_at)<=nowDate) && (settings.renewal_policy==='manual' || !allowRenewal)) {
        level=null; action='expired';

      } else if (current && current.status==='revoked') {
        level=null; action='revoked';
      } else if (next) {
        level=next.level; expiresAt=new Date(nowDate.getTime()+Number(settings.validity_days)*86400000); action=current?'renewed':'activated';
      } else if (current && current.status==='active') {
        level=null; action='expired';
      }
      if (level==null) {
        if (current && current.status==='active') await c.query("UPDATE sip_memberships SET status='expired',eligible_diamonds=$2,updated_at=now() WHERE user_id=$1",[userId,String(eligible)]);
        if (current && current.status==='active') await c.query(`INSERT INTO sip_membership_history(user_id,old_level,new_level,action,eligible_diamonds,starts_at,expires_at,actor_id,reason) VALUES($1,$2,NULL,'expired',$3,$4,$5,$6,$7)`,[userId,current.level,String(eligible),current.starts_at,current.expires_at,actorId,reason]);
        return {level:null,status:current&&current.status==='revoked'?'revoked':(current?'expired':'none'),eligibleDiamonds:String(eligible)};
      }
      const startsAt=(action==='upgraded' && current)?current.starts_at:nowDate;
      await c.query(`INSERT INTO sip_memberships(user_id,level,status,eligible_diamonds,starts_at,expires_at)
        VALUES($1,$2,'active',$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET level=EXCLUDED.level,status='active',eligible_diamonds=EXCLUDED.eligible_diamonds,starts_at=EXCLUDED.starts_at,expires_at=EXCLUDED.expires_at,updated_at=now()`,[userId,level,String(eligible),startsAt,expiresAt]);
      if (!current || Number(current.level)!==Number(level) || current.status!=='active') {
        await c.query(`INSERT INTO sip_membership_history(user_id,old_level,new_level,action,eligible_diamonds,starts_at,expires_at,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[userId,current?current.level:null,level,action,String(eligible),startsAt,expiresAt,actorId,reason]);
      }
      return {level:Number(level),previousLevel:current&&current.status==='active'&&new Date(current.expires_at)>nowDate?Number(current.level):0,action,status:'active',eligibleDiamonds:String(eligible),startsAt,expiresAt};
    });
  }
  async function getMine(userId) {
    await syncUserSources(userId);
    await recalculate(userId, { reason:'membership_view' });
    const p=pool(), [cfg,tot,cur,hist,rows,refunds]=await Promise.all([
      config(p),totals(userId,p),p.query('SELECT * FROM sip_memberships WHERE user_id=$1',[userId]),
      p.query('SELECT old_level,new_level,action,eligible_diamonds,starts_at,expires_at,reason,created_at FROM sip_membership_history WHERE user_id=$1 ORDER BY id DESC LIMIT 50',[userId]),
      p.query(`SELECT source_type,source_id,diamonds_delta::text,amount_units::text,created_at FROM sip_recharge_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 100`,[userId]),
      p.query(`SELECT source_type,source_id,amount_units::text,reference,reason,created_at FROM sip_recharge_refunds WHERE user_id=$1 ORDER BY id DESC LIMIT 100`,[userId])
    ]);
    const membership=cur.rows[0]||null, active=cfg.settings.enabled&&membership&&membership.status==='active'&&new Date(membership.expires_at)>now()&&cfg.levels.some(x=>Number(x.level)===Number(membership.level)&&x.enabled);
    const currentLevel=active?cfg.levels.find(x=>Number(x.level)===Number(membership.level)):null;
    const eligible=tot.eligibleDiamonds;
    const next=cfg.levels.find(x=>x.enabled&&BigInt(x.threshold_diamonds)>eligible);
    const progressBase=currentLevel?BigInt(currentLevel.threshold_diamonds):0n;
    const progress=next?Math.max(0,Math.min(100,Number((eligible-progressBase)*100n/(BigInt(next.threshold_diamonds)-progressBase)))):100;
    return {membership:active?{level:Number(membership.level),tagName:currentLevel.tag_name,color:currentLevel.username_color,animationEnabled:currentLevel.animation_enabled,badgeAsset:currentLevel.badge_asset,startsAt:membership.starts_at,expiresAt:membership.expires_at}:null,
      status:active?'active':(membership?membership.status:'none'), eligibleDiamonds:String(eligible),eligibleAmount:String(eligible/DIAMONDS_PER_UNIT),sellerAmount:String(tot.sellerAmount),onlineAmount:String(tot.onlineAmount),sellerDiamonds:String(tot.sellerAmount*DIAMONDS_PER_UNIT),onlineDiamonds:String(tot.onlineAmount*DIAMONDS_PER_UNIT),
      nextLevel:next?{level:Number(next.level),tagName:next.tag_name,thresholdDiamonds:next.threshold_diamonds,remainingDiamonds:String(BigInt(next.threshold_diamonds)>eligible?BigInt(next.threshold_diamonds)-eligible:0n),remainingAmount:String((BigInt(next.threshold_diamonds)>eligible?BigInt(next.threshold_diamonds)-eligible:0n)/DIAMONDS_PER_UNIT)}:null,
      progressPercent:progress,levels:cfg.levels,history:hist.rows,recharges:rows.rows,refunds:refunds.rows};
  }
  async function adminConfig() { return config(pool()); }
  async function updateConfig(adminId, body) {
    const updated=await withTx(async c=>{
      const prev=await config(c); if(String(body.reason||'').trim().length<3) throw fail('reason_required','Admin reason is required for SIP configuration changes'); const enabled=body.enabled==null?prev.settings.enabled:!!body.enabled;
      const validity=body.validityDays==null?Number(prev.settings.validity_days):Number(body.validityDays);
      const renewal=body.renewalPolicy==null?prev.settings.renewal_policy:String(body.renewalPolicy);
      if(!Number.isInteger(validity)||validity<1||validity>3650||!['manual','on_eligible_recharge'].includes(renewal)) throw fail('invalid_config','Invalid validity or renewal policy');
      await c.query(`UPDATE sip_settings SET enabled=$1,validity_days=$2,renewal_policy=$3,updated_by=$4,updated_at=now() WHERE singleton=TRUE`,[enabled,validity,renewal,adminId]);
      if(Array.isArray(body.levels)) for(const item of body.levels){
        const n=Number(item.level), threshold=String(item.thresholdDiamonds||'');
        const badge=item.badgeAsset==null||item.badgeAsset===''?null:String(item.badgeAsset);
        if(!Number.isInteger(n)||n<1||n>8||!/^\d{1,16}$/.test(threshold)||BigInt(threshold)<1n||!color(item.usernameColor)||String(item.tagName||'').trim().length<1||String(item.tagName).length>30||(badge&&!/^\/assets\/sip-badges\/sip-[1-8]\.png$/.test(badge))) throw fail('invalid_level','Invalid SIP level configuration');
        await c.query(`UPDATE sip_levels SET enabled=$2,threshold_diamonds=$3,tag_name=$4,username_color=$5,animation_enabled=$6,badge_asset=$7,updated_at=now() WHERE level=$1`,[n,item.enabled!==false,threshold,String(item.tagName).trim(),String(item.usernameColor),item.animationEnabled!==false,badge]);
      }
      await c.query(`INSERT INTO sip_admin_audit(admin_id,action,previous_value,new_value,reason) VALUES($1,'config.update',$2::jsonb,$3::jsonb,$4)`,[adminId,JSON.stringify(prev),JSON.stringify(body),String(body.reason||'').slice(0,300)]);
      return config(c);
    });
    const ids=(await pool().query('SELECT DISTINCT user_id FROM sip_recharge_ledger')).rows;
    for (const row of ids) { await recalculate(row.user_id,{reason:'admin_config_changed',actorId:adminId}); try { await onChanged(row.user_id); } catch (_) {} }
    return updated;
  }
  async function adminRefund({adminId,userPublicId,sourceType,sourceId,amountUnits,reference,reason}) {
    if(!publicId(userPublicId)||!['seller','online'].includes(sourceType)||!/^\d+$/.test(String(sourceId||''))||!/^[-A-Za-z0-9_.:]{8,80}$/.test(String(reference||''))||!/^\d+$/.test(String(amountUnits||''))||BigInt(amountUnits)<=0n||String(reason||'').trim().length<3) throw fail('invalid_refund','User, source, amount, unique reference and reason are required');
    return withTx(async c=>{
      const u=(await c.query('SELECT id FROM users WHERE public_id=$1 FOR UPDATE',[userPublicId])).rows[0];if(!u)throw fail('not_found','User not found',404);
      const source=(await c.query('SELECT amount_units FROM sip_recharge_ledger WHERE user_id=$1 AND source_type=$2 AND source_id=$3 FOR UPDATE',[u.id,sourceType,String(sourceId)])).rows[0];if(!source)throw fail('source_not_found','Verified recharge source not found',404);
      const used=(await c.query('SELECT COALESCE(SUM(amount_units),0)::text n FROM sip_recharge_refunds WHERE user_id=$1 AND source_type=$2 AND source_id=$3',[u.id,sourceType,String(sourceId)])).rows[0];
      if(BigInt(used.n)+BigInt(amountUnits)>BigInt(source.amount_units))throw fail('refund_exceeds_recharge','Refund exceeds the remaining eligible recharge amount',409);
      await c.query('INSERT INTO sip_recharge_refunds(user_id,source_type,source_id,amount_units,reference,reason,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[u.id,sourceType,String(sourceId),String(amountUnits),String(reference),String(reason).trim().slice(0,300),adminId]);
      await c.query(`INSERT INTO sip_admin_audit(admin_id,target_user_id,action,previous_value,new_value,reason) VALUES($1,$2,'recharge.refund',$3::jsonb,$4::jsonb,$5)`,[adminId,u.id,JSON.stringify({sourceType,sourceId,alreadyRefunded:used.n}),JSON.stringify({amountUnits:String(amountUnits),reference}),String(reason).trim().slice(0,300)]);
      return {userInternalId:u.id,eligibleRefundUnits:String(amountUnits)};
    }).then(async result=>{await recalculate(result.userInternalId,{reason:'verified_refund',actorId:adminId});try{await onChanged(result.userInternalId);}catch(_){}return {refunded:true,eligibleRefundUnits:result.eligibleRefundUnits};});
  }
  async function adminUser(publicUserId) {
    if(!publicId(publicUserId)) throw fail('invalid_user','Enter a valid 8-digit user ID');
    const p=pool(),u=(await p.query('SELECT id,public_id,display_name FROM users WHERE public_id=$1',[publicUserId])).rows[0];
    if(!u) throw fail('not_found','User not found',404);
    const data=await getMine(u.id); return {user:{id:u.public_id,name:u.display_name},...data};
  }
  async function adminSet({adminId,userPublicId,level,days=30,status='active',reason=''}) {
    if(!publicId(userPublicId)||!Number.isInteger(Number(level))||Number(level)<1||Number(level)>8||!['active','revoked'].includes(status)||String(reason||'').trim().length<3) throw fail('invalid_input','Invalid user, SIP level or status');
    return withTx(async c=>{
      const u=(await c.query('SELECT id FROM users WHERE public_id=$1 FOR UPDATE',[userPublicId])).rows[0]; if(!u) throw fail('not_found','User not found',404);
      const prev=(await c.query('SELECT * FROM sip_memberships WHERE user_id=$1 FOR UPDATE',[u.id])).rows[0]||{};
      const expires=new Date(now().getTime()+Math.min(Math.max(Number(days)||30,1),3650)*86400000);
      if(status==='revoked') await c.query("UPDATE sip_memberships SET status='revoked',updated_at=now() WHERE user_id=$1",[u.id]);
      else await c.query(`INSERT INTO sip_memberships(user_id,level,status,eligible_diamonds,starts_at,expires_at) VALUES($1,$2,'active',GREATEST(0,COALESCE((SELECT SUM(eligibility_diamonds) FROM sip_recharge_ledger WHERE user_id=$1),0)-COALESCE((SELECT SUM(amount_units*10000) FROM sip_recharge_refunds WHERE user_id=$1),0)),now(),$3) ON CONFLICT(user_id) DO UPDATE SET level=EXCLUDED.level,status='active',starts_at=now(),expires_at=$3,updated_at=now()`,[u.id,Number(level),expires]);
      const current=(await c.query('SELECT * FROM sip_memberships WHERE user_id=$1',[u.id])).rows[0]||null;
      await c.query(`INSERT INTO sip_membership_history(user_id,old_level,new_level,action,eligible_diamonds,starts_at,expires_at,actor_id,reason) VALUES($1,$2,$3,$4,COALESCE($5,0),$6,$7,$8,$9)`,[u.id,prev.level||null,current?current.level:null,status==='revoked'?'revoked':'activated',current?current.eligible_diamonds:'0',current&&current.starts_at,current&&current.expires_at,adminId,String(reason).slice(0,300)]);
      await c.query(`INSERT INTO sip_admin_audit(admin_id,target_user_id,action,previous_value,new_value,reason) VALUES($1,$2,'membership.manual',$3::jsonb,$4::jsonb,$5)`,[adminId,u.id,JSON.stringify(prev),JSON.stringify(current||{}),String(reason).slice(0,300)]);
      return current;
    });
  }
  return {config,adminConfig,updateConfig,recordRecharge,recalculate,getMine,adminUser,adminSet,adminRefund,syncUserSources};
}
// Net qualifying diamonds = verified recharges minus verified refunds, never below zero.
function netEligible(v){ const n=BigInt(v); return n<0n?0n:n; }
function netEligibleFromUnits(rechargeUnits, refundUnits){ return netEligible((BigInt(rechargeUnits)-BigInt(refundUnits))*DIAMONDS_PER_UNIT); }
function eligibleAmountFromDiamonds(diamonds){ return BigInt(diamonds)/DIAMONDS_PER_UNIT; }
function levelForDiamonds(diamonds, thresholds=DEFAULTS){ const d=BigInt(diamonds); let level=0; thresholds.forEach((t,i)=>{if(d>=BigInt(t))level=i+1;}); return level; }
module.exports={createSipService,DIAMONDS_PER_UNIT,DEFAULTS,eligibleAmountFromDiamonds,levelForDiamonds,netEligible,netEligibleFromUnits};
