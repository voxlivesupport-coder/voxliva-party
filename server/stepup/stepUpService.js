'use strict';
// Admin TOTP enrolment + step-up verification. Enrolment is two-phase (begin -> confirm with a valid code), a code step can be used once (replay-proof, enforced by
// the store with an atomic "last_step < step" update), and verification attempts are rate-limited per user (fail closed).
const totp = require('./totp');
class StepUpError extends Error { constructor(code, message, status = 403) { super(message); this.code = code; this.status = status; } }

function createStepUpService({ store, sealKey, limiter, now = Date.now, required = false }) {
  const seal = required || sealKey ? totp.sealer(sealKey) : null;
  const need = () => { if (!seal) throw new StepUpError('totp_unavailable', 'TOTP is not configured on this server (TOTP_ENC_KEY)', 503); return seal; };
  const throttle = async (userId) => { const r = await limiter.hit('totp:' + userId); if (!r.allowed) throw new StepUpError('totp_rate_limited', 'Too many attempts. Try again later.', 429); };
  return {
    required,
    async begin(user) {
      const s = need(); const row = await store.get(user.id);
      if (row && row.enabled) throw new StepUpError('already_enrolled', 'TOTP is already enabled. Ask a Super Admin to reset it.', 409);
      const secret = totp.newSecret(); await store.putPending(user.id, s.seal(secret));
      return { secret, otpauth: totp.otpauthUri(secret, 'admin-' + user.public_id) };
    },
    async confirm(user, codeIn) {
      const s = need(); await throttle(user.id); const row = await store.get(user.id);
      if (!row || row.enabled) throw new StepUpError('no_pending_enrolment', 'No enrolment in progress', 409);
      const step = totp.verify(s.open(row.secret_enc), codeIn, now()); if (step === null) throw new StepUpError('bad_code', 'Invalid code');
      if (!(await store.enable(user.id, step))) throw new StepUpError('bad_code', 'Invalid code');
      return { enabled: true };
    },
    // Throws unless `codeIn` is a fresh valid code for this admin. Never called with client-chosen user ids.
    async assertStepUp(user, codeIn) {
      if (!required) return true;
      const s = need(); await throttle(user.id); const row = await store.get(user.id);
      if (!row || !row.enabled) throw new StepUpError('totp_enrollment_required', 'Two-factor enrolment is required for this action', 403);
      const step = totp.verify(s.open(row.secret_enc), codeIn, now()); if (step === null) throw new StepUpError('step_up_required', 'A valid authenticator code is required');
      if (!(await store.consumeStep(user.id, step))) throw new StepUpError('step_up_required', 'That code was already used. Wait for the next one.');   // replay
      return true;
    },
    reset: (targetUserId) => store.remove(targetUserId)
  };
}
// Express middleware: reads X-Step-Up-Code. When step-up is not required by config it is a no-op (so enabling it is an explicit operator decision).
function requireStepUp(service) {
  const mw = async (req, res, next) => {
    try { await service.assertStepUp(req.user, req.headers['x-step-up-code']); next(); }
    catch (e) { res.status(e.status || 500).json({ success: false, error: e.code || 'error', message: e.status ? e.message : 'Error' }); }
  };
  mw.stepUp = true; return mw;
}
module.exports = { createStepUpService, requireStepUp, StepUpError };
