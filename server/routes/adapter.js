'use strict';
// Handlers are plain async functions: (ctx) => ({ status?, body }) so they can be unit-tested without Express.
// ctx = { body, query, params, user, sessionId, ip, headers }
const PG_CLIENT_ERRORS = {
  '23505': [409, 'conflict', 'This already exists'],
  '23503': [409, 'reference_conflict', 'A related record is missing or still in use'],
  '23514': [400, 'constraint_violation', 'That value is not allowed'],
  '23502': [400, 'bad_request', 'A required value is missing'],
  '22P02': [400, 'bad_request', 'Invalid value'],
  '22003': [400, 'bad_request', 'Value out of range'],
  '22001': [400, 'bad_request', 'Value too long']
};
function errorBody(e) {
  if (e && e.status && e.code) {
    const out = { success: false, error: e.code, message: e.message };
    if (e.field) out.field = e.field;
    if (e.roomId) out.roomId = e.roomId;
    if (e.retryAfterMs) out.retryAfterSeconds = Math.ceil(e.retryAfterMs / 1000);
    return { status: e.status, body: out };
  }
  // PostgreSQL data errors that a request can cause (duplicate, bad reference, out-of-range value) are the CLIENT's problem: 4xx, never a 500.
  // They are still logged with their SQLSTATE so a real bug stays visible. Money rules are enforced in the service layer BEFORE the database, so
  // this mapping never replaces a balance check; it only turns the last-line constraint (CHECK / UNIQUE) into a clean answer.
  if (e && typeof e.code === 'string' && e.severity && PG_CLIENT_ERRORS[e.code]) {
    const [status, code, message] = PG_CLIENT_ERRORS[e.code];
    console.warn('[db-constraint]', e.code, e.constraint || '', e.table || '');
    return { status, body: { success: false, error: code, message } };
  }
  console.error('[error]', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e);
  const body = { success: false, error: 'internal_error', message: 'Something went wrong' };
  // Internals are hidden by default. Setting EXPOSE_ERRORS=true in .env (testing only!) adds a short reason so the real cause shows on screen.
  if (process.env.EXPOSE_ERRORS === 'true' && process.env.NODE_ENV !== 'production') {
    body.detail = String((e && ((e.code ? e.code + ': ' : '') + (e.message || e))) || 'unknown').replace(/postgres(ql)?:\/\/\S+/gi, '[db-url]').slice(0, 200);
  }
  return { status: 500, body };
}
function wrap(handler) {
  return async (req, res) => {
    try {
      const out = await handler({ body: req.body || {}, query: req.query || {}, params: req.params || {}, user: req.user, sessionId: req.sessionId, ip: req.ip, headers: req.headers, rawBody: req.rawBody });
      if (out.headers) res.set(out.headers);
      res.status(out.status || 200).json({ success: true, ...(out.body || {}) });
    } catch (e) {
      const r = errorBody(e);
      if (r.body.retryAfterSeconds) res.set('Retry-After', String(r.body.retryAfterSeconds));
      res.status(r.status).json(r.body);
    }
  };
}
module.exports = { wrap, errorBody };
