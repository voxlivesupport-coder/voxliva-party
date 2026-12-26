'use strict';
const { errorBody } = require('../routes/adapter');
const { AuthError } = require('../auth/authService');
const { hasLegacyAdminAccess, requirePermission, requireModule } = require('../auth/permissions');

function bearer(headers) { const h = (headers && headers.authorization) || ''; return h.startsWith('Bearer ') ? h.slice(7).trim() : ''; }

function requireAuth(authService) {
  return async (req, res, next) => {
    try {
      const { user, sessionId } = await authService.authenticate(bearer(req.headers));
      req.user = user; req.sessionId = sessionId; next();
    } catch (e) { const r = errorBody(e instanceof AuthError ? e : new AuthError('unauthorized', 'Unauthorized')); res.status(r.status).json(r.body); }
  };
}
function requireAdmin(req, res, next) {
  if (!req.user || !hasLegacyAdminAccess(req.user)) return res.status(403).json({ success: false, error: 'forbidden', message: 'Admin only' });
  next();
}
module.exports = { requireAuth, requireAdmin, requirePermission, requireModule, bearer };
