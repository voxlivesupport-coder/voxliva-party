'use strict';
// Late-bound step-up middleware so route modules can reference it before the service exists. FAIL CLOSED: if no service was installed, the guarded action is refused.
let svc = null;
const { requireStepUp } = require('./stepUpService');
function install(service) { svc = service; }
const stepUpGuard = (req, res, next) => (svc ? requireStepUp(svc)(req, res, next) : res.status(503).json({ success: false, error: 'step_up_unavailable' }));
stepUpGuard.stepUp = true;
module.exports = { install, stepUpGuard, current: () => svc };
