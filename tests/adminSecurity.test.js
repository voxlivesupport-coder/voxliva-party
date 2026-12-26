'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requireAdmin } = require('../server/middleware/auth');
const { createPhotoService, UploadError } = require('../server/services/photoService');

test('admin middleware denies missing and ordinary users, allows admin role', () => {
  const res = { statusCode: 200, body: null, status(n) { this.statusCode=n; return this; }, json(v) { this.body=v; return this; } };
  let next = 0;
  requireAdmin({user:null},res,()=>next++);
  assert.equal(res.statusCode,403);
  requireAdmin({user:{role:'user'}},res,()=>next++);
  assert.equal(res.statusCode,403);
  requireAdmin({user:{role:'admin'}},res,()=>next++);
  assert.equal(next,1);
});

test('DP ban is enforced at profile-photo upload service before file writes', async () => {
  const svc=createPhotoService({config:{storage:{driver:'local',dir:'/tmp/voxliva-test-uploads',maxBytes:1024}},store:{updateProfile:async()=>{throw new Error('must not write')}}});
  await assert.rejects(svc.savePhoto({id:1,dp_banned:true},Buffer.from('not an image')),e=>e instanceof UploadError&&e.code==='dp_banned'&&e.status===403);
});
