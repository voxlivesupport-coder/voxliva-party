'use strict';
const { wrap } = require('./adapter');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { stepUpGuard } = require('../stepup/registry');
const { getPool } = require('../db');

function mountSipRoutes(app,{authService,limiting,sip,hub}) {
  const auth=requireAuth(authService);
  const read=requirePermission('sip.read');
  const manage=requirePermission('sip.manage');
  const limit=limiting.expressLimit(limiting.createLimiter({windowMs:60000,max:60}),req=>'sip:'+req.user.id);
  app.get('/api/sip/config',auth,wrap(async()=>({body:await sip.adminConfig().then(x=>({settings:x.settings,levels:x.levels.map(l=>({level:Number(l.level),enabled:l.enabled,thresholdDiamonds:l.threshold_diamonds,tagName:l.tag_name,usernameColor:l.username_color,animationEnabled:l.animation_enabled,badgeAsset:l.badge_asset}))}))})));
  app.get('/api/sip/me',auth,wrap(async c=>({body:await sip.getMine(c.user.id)})));
  app.get('/api/admin/sip/config',auth,read,wrap(async()=>({body:await sip.adminConfig()})));
  app.put('/api/admin/sip/config',auth,manage,stepUpGuard,limit,wrap(async c=>({body:await sip.updateConfig(c.user.id,c.body||{})})));
  app.get('/api/admin/sip/user/:id',auth,read,wrap(async c=>({body:await sip.adminUser(c.params.id)})));
  app.post('/api/admin/sip/user',auth,manage,stepUpGuard,limit,wrap(async c=>{
    const membership=await sip.adminSet({adminId:c.user.id,userPublicId:c.body.userId,level:Number(c.body.level),days:Number(c.body.days)||30,status:c.body.status||'active',reason:c.body.reason||''});
    const p=getPool(); const u=(await p.query('SELECT id FROM users WHERE public_id=$1',[c.body.userId])).rows[0];
    if(u&&hub&&hub.userUpdated) Promise.resolve().then(()=>hub.userUpdated(u.id)).catch(()=>{});
    return {body:{membership}};
  }));
  app.post('/api/admin/sip/refund',auth,manage,stepUpGuard,limit,wrap(async c=>({body:await sip.adminRefund({adminId:c.user.id,userPublicId:c.body.userId,sourceType:c.body.sourceType,sourceId:c.body.sourceId,amountUnits:c.body.amountUnits,reference:c.body.reference,reason:c.body.reason})})));
  app.get('/api/admin/sip/transactions',auth,read,wrap(async c=>{
    const q=String(c.query.q||'').trim().slice(0,80),type=['seller','online'].includes(c.query.source)?c.query.source:null;
    const vals=[];let where='TRUE';if(type){vals.push(type);where+=` AND l.source_type=$${vals.length}`;}if(q){vals.push('%'+q+'%');where+=` AND (l.source_id ILIKE $${vals.length} OR u.public_id ILIKE $${vals.length} OR u.display_name ILIKE $${vals.length})`;}
    vals.push(Math.min(Math.max(Number(c.query.limit)||100,1),500));
    const r=await getPool().query(`SELECT l.source_type,l.source_id,l.diamonds_delta::text,l.created_at,u.public_id user_id,u.display_name name FROM sip_recharge_ledger l JOIN users u ON u.id=l.user_id WHERE ${where} ORDER BY l.id DESC LIMIT $${vals.length}`,vals);
    return {body:{transactions:r.rows}};
  }));
}
module.exports={mountSipRoutes};
