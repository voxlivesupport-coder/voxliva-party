'use strict';
// Manual UPI recharge. There is NO automated UPI verification here (no payment-provider integration exists): a human finance reviewer compares the
// user's UTR + screenshot against the real bank/UPI statement, then approves or rejects. Uploading a screenshot or submitting a UTR NEVER credits anything.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { detectImageType } = require('../services/photoService');

class RechargeError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

const REF = /^RC[A-Z0-9]{12}$/;
const normUtr = (v) => String(v == null ? '' : v).replace(/[\s-]/g, '').toUpperCase();
// UPI UTRs are 12 digits; some banks use alphanumeric references. Accept 8-30 alphanumerics.
const validUtr = (n) => /^[A-Z0-9]{8,30}$/.test(n);
const newRef = () => 'RC' + crypto.randomBytes(8).toString('hex').toUpperCase().slice(0, 12);

function dto(r, { forStaff = false } = {}) {
  const o = { ref: r.public_ref, amountInr: Number(r.amount_inr), utr: r.utr, status: r.status, hasProof: !!r.proof_name, diamonds: r.diamonds == null ? null : Number(r.diamonds), createdAt: r.created_at, reviewedAt: r.reviewed_at || null };
  if (r.status === 'rejected') o.note = r.decision_note || null;
  if (forStaff) Object.assign(o, { userId: r.user_public_id || null, note: r.decision_note || null });
  return o;
}

function createRechargeService({ wallet, store, config = {}, fsImpl = fs, now = () => Date.now(), notify = null, sip = null }) {
  // Push after the DB transaction has committed; never affects the financial result. Payload is a fixed template (no amounts/names).
  const push = (userId) => { if (notify) Promise.resolve().then(() => notify(userId, 'recharge_decision', { link: 'voxliva://wallet' })).catch(() => {}); };
  const cfg = {
    maxInr: Number(config.maxInr) > 0 ? Number(config.maxInr) : 100000,
    minInr: Number(config.minInr) > 0 ? Number(config.minInr) : 1,
    maxPending: Number(config.maxPending) > 0 ? Number(config.maxPending) : 3,
    requireProof: config.requireProof !== false,
    diamondsPerInr: Number(config.diamondsPerInr) > 0 ? Number(config.diamondsPerInr) : 0,   // 0 = the owner has not defined a rate: the reviewer must enter diamonds
    maxDiamonds: Number(config.maxDiamonds) > 0 ? Number(config.maxDiamonds) : 1e10,
    proofDir: path.resolve(config.proofDir || './storage/proofs'),
    proofMaxBytes: Number(config.proofMaxBytes) > 0 ? Number(config.proofMaxBytes) : 5 * 1024 * 1024
  };
  const isStaffAllowed = (u) => u && u.role === 'admin';

  return {
    cfg,
    async create(user, { amountInr, utr, idempotencyKey } = {}) {
      const amount = Number(amountInr);
      if (!Number.isSafeInteger(amount) || amount < cfg.minInr || amount > cfg.maxInr) throw new RechargeError('bad_amount', `Amount must be a whole number of rupees between ${cfg.minInr} and ${cfg.maxInr}`);
      const utrNorm = normUtr(utr);
      if (!validUtr(utrNorm)) throw new RechargeError('bad_utr', 'Enter the UTR / reference number exactly as shown in your UPI app (8-30 letters or digits)');
      if (idempotencyKey != null && !/^[A-Za-z0-9_\-:.]{8,80}$/.test(String(idempotencyKey))) throw new RechargeError('bad_idempotency_key', 'idempotencyKey must be 8-80 chars [A-Za-z0-9_-:.]');
      if (user.banned) throw new RechargeError('forbidden', 'Account restricted', 403);
      // Best-effort cap (the UTR unique index is the hard control); a replay of the same idempotency key must not be blocked by it.
      if ((await store.countPendingRecharges(user.id)) >= cfg.maxPending) {
        const replay = idempotencyKey ? (await store.listRecharges({ userId: user.id, limit: 50 })).find((r) => r.idempotency_key === String(idempotencyKey)) : null;
        if (!replay) throw new RechargeError('too_many_pending', 'You already have pending recharge requests. Wait for them to be reviewed.', 429);
      }
      try {
        const { row, replayed } = await store.createRecharge({ ref: newRef(), userId: user.id, amountInr: amount, utr: String(utr).trim().slice(0, 40), utrNorm, idempotencyKey: idempotencyKey == null ? null : String(idempotencyKey) });
        return { replayed, request: dto(row) };
      } catch (e) {
        if (e.code === 'duplicate_utr') throw new RechargeError('duplicate_utr', 'This UTR has already been submitted', 409);
        throw e;
      }
    },

    // Private proof storage: NOT under the public /uploads static route. Served only through proofFor() to the owner or finance reviewers.
    async attachProof(user, ref, buffer) {
      if (!REF.test(String(ref))) throw new RechargeError('not_found', 'Request not found', 404);
      if (!Buffer.isBuffer(buffer) || !buffer.length) throw new RechargeError('empty_upload', 'No image data received');
      if (buffer.length > cfg.proofMaxBytes) throw new RechargeError('too_large', 'Image too large', 413);
      const t = detectImageType(buffer);
      if (!t) throw new RechargeError('bad_type', 'Only JPEG, PNG or WebP images are allowed', 415);
      const cur = await store.getRecharge(ref);
      if (!cur || cur.user_id !== user.id) throw new RechargeError('not_found', 'Request not found', 404);   // same answer for "not yours": no enumeration
      if (cur.status !== 'pending') throw new RechargeError('not_pending', 'This request has already been reviewed', 409);
      const name = `${crypto.randomBytes(16).toString('hex')}.${t.ext}`;
      await fsImpl.promises.mkdir(cfg.proofDir, { recursive: true, mode: 0o700 });
      await fsImpl.promises.writeFile(path.join(cfg.proofDir, name), buffer, { mode: 0o600 });
      const row = await store.setRechargeProof(ref, user.id, name);
      if (!row) { await fsImpl.promises.unlink(path.join(cfg.proofDir, name)).catch(() => {}); throw new RechargeError('not_pending', 'This request has already been reviewed', 409); }
      return { request: dto(row) };
    },
    // Returns { file, mime } if the viewer may see it. Owner, or staff holding recharge.review (checked by the route's permission guard AND again here).
    async proofFor(viewer, ref, { staff = false } = {}) {
      if (!REF.test(String(ref))) throw new RechargeError('not_found', 'Request not found', 404);
      const r = await store.getRecharge(ref);
      if (!r || !r.proof_name || !(r.user_id === viewer.id || (staff && isStaffAllowed(viewer)))) throw new RechargeError('not_found', 'Proof not found', 404);
      if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(r.proof_name)) throw new RechargeError('not_found', 'Proof not found', 404);   // never build a path from anything unexpected
      const ext = r.proof_name.split('.')[1];
      return { file: path.join(cfg.proofDir, r.proof_name), mime: ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp' };
    },

    async mine(user, q = {}) { return (await store.listRecharges({ userId: user.id, limit: Math.min(Math.max(parseInt(q.limit, 10) || 30, 1), 100) })).map((r) => dto(r)); },
    async list(q = {}) {
      const status = ['pending', 'approved', 'rejected'].includes(q.status) ? q.status : null;
      return (await store.listRecharges({ status, limit: Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200) })).map((r) => dto(r, { forStaff: true }));
    },

    // Approve = credit. One DB transaction: wallet row lock + request row lock + status change + ledger credit + audit. Concurrent approvals serialize on the
    // request row lock; the loser sees status<>'pending' and gets the original outcome (replayed) - the wallet is credited exactly once.
    async approve(reviewer, ref, { diamonds, note } = {}) {
      if (!REF.test(String(ref))) throw new RechargeError('not_found', 'Request not found', 404);
      const pre = await store.getRecharge(ref);
      if (!pre) throw new RechargeError('not_found', 'Request not found', 404);
      const out = await wallet.withWallets([pre.user_id], async ({ t, apply }) => {
        const r = await t.getRechargeForUpdate(ref);
        if (!r) throw new RechargeError('not_found', 'Request not found', 404);
        if (r.user_id === reviewer.id) throw new RechargeError('self_review', 'You cannot review your own recharge request', 403);   // separation of duties
        if (r.status === 'approved') return { replayed: true, request: dto(r, { forStaff: true }) };
        if (r.status !== 'pending') throw new RechargeError('not_pending', 'This request was already ' + r.status, 409);
        if (cfg.requireProof && !r.proof_name) throw new RechargeError('proof_required', 'No payment proof has been uploaded for this request', 409);
        let d = diamonds == null || diamonds === '' ? (cfg.diamondsPerInr ? Number(r.amount_inr) * cfg.diamondsPerInr : NaN) : Number(diamonds);
        if (!Number.isSafeInteger(d) || d < 1 || d > cfg.maxDiamonds) throw new RechargeError('bad_diamonds', 'Enter the number of diamonds to credit (positive whole number)');
        const decided = await t.decideRecharge(r.id, { status: 'approved', diamonds: d, reviewerId: reviewer.id, note: String(note || '').slice(0, 300) });
        if (!decided) throw new RechargeError('not_pending', 'This request was already reviewed', 409);
        await apply({ userId: r.user_id, currency: 'diamonds', delta: d, kind: 'recharge', refType: 'recharge_request', refId: String(r.id), idempotencyKey: 'recharge:' + r.id, meta: { ref, utr: r.utr_norm, amountInr: Number(r.amount_inr), reviewerId: reviewer.id } });
        await t.audit(reviewer.id, 'recharge.approve', ref, { userId: r.user_id, amountInr: Number(r.amount_inr), diamonds: d, utr: r.utr_norm });
        return { replayed: false, request: dto(decided, { forStaff: true }) };
      });
      if (!out.replayed) {
        if (sip && typeof sip.recordRecharge === 'function') { try { await sip.recordRecharge({ userId: pre.user_id, sourceType: 'online', sourceId: String(pre.id), diamonds: String(out.request.diamonds), amountUnits: String(pre.amount_inr) }); } catch (e) { console.error('[sip] online recharge reconciliation pending:', e.message); } }
        push(pre.user_id);
      }
      return out;
    },
    async reject(reviewer, ref, { reason } = {}) {
      if (!REF.test(String(ref))) throw new RechargeError('not_found', 'Request not found', 404);
      const text = String(reason || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
      if (text.length < 3) throw new RechargeError('reason_required', 'A reason is required');
      const pre = await store.getRecharge(ref);
      if (!pre) throw new RechargeError('not_found', 'Request not found', 404);
      const out = await wallet.withWallets([pre.user_id], async ({ t }) => {
        const r = await t.getRechargeForUpdate(ref);
        if (!r) throw new RechargeError('not_found', 'Request not found', 404);
        if (r.user_id === reviewer.id) throw new RechargeError('self_review', 'You cannot review your own recharge request', 403);
        if (r.status === 'rejected') return { replayed: true, request: dto(r, { forStaff: true }) };
        if (r.status !== 'pending') throw new RechargeError('not_pending', 'This request was already ' + r.status + '. Reverse an approved recharge with a wallet adjustment (audited).', 409);
        const decided = await t.decideRecharge(r.id, { status: 'rejected', diamonds: null, reviewerId: reviewer.id, note: text });
        if (!decided) throw new RechargeError('not_pending', 'This request was already reviewed', 409);
        await t.audit(reviewer.id, 'recharge.reject', ref, { userId: r.user_id, amountInr: Number(r.amount_inr), reason: text });
        return { replayed: false, request: dto(decided, { forStaff: true }) };
      });
      if (!out.replayed) push(pre.user_id);
      return out;
    },
    reconcile() { return store.reconcileRecharges(); }
  };
}
module.exports = { createRechargeService, RechargeError, normUtr, validUtr };
