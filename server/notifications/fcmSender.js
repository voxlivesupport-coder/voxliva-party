'use strict';
// Firebase Cloud Messaging sender (firebase-admin, optional dependency). Returns null when Firebase is not configured: callers then skip pushing.
// send(tokens, message) -> { results: [{ token, ok, invalid, code }] }. `invalid` marks tokens FCM says are dead so the registry can delete them.
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);
function serviceAccount(config) {
  const raw = config.firebaseBase64 ? Buffer.from(config.firebaseBase64, 'base64').toString('utf8') : config.firebaseJson;
  if (raw) return JSON.parse(raw);
  if (config.googleCredentialsPath) return JSON.parse(require('fs').readFileSync(config.googleCredentialsPath, 'utf8'));
  if (config.firebaseClientEmail && config.firebasePrivateKey && config.firebaseProjectId) return { type: 'service_account', project_id: config.firebaseProjectId, client_email: config.firebaseClientEmail, private_key: config.firebasePrivateKey };
  return null;
}
function createFcmSender(config, injectedAdmin = null) {
  try {
    const sa = serviceAccount(config); if (!sa) return null;
    if (!config.firebaseProjectId || sa.project_id !== config.firebaseProjectId) { console.error('[fcm] service-account project does not match FIREBASE_PROJECT_ID; push disabled'); return null; }
    const admin = injectedAdmin || require('firebase-admin');
    if (!injectedAdmin && !admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa), projectId: sa.project_id });
    return {
      async send(tokens, message) {
        const out = [];
        for (let i = 0; i < tokens.length; i += 500) {       // FCM multicast limit
          const batch = tokens.slice(i, i + 500);
          const r = await admin.messaging().sendEachForMulticast({ tokens: batch, notification: message.notification, data: message.data, android: { priority: 'high', notification: { channelId: message.channelId, ...(message.android || {}) } } });
          r.responses.forEach((x, j) => out.push({ token: batch[j], ok: x.success, invalid: !x.success && !!x.error && DEAD.has(x.error.code), code: x.error ? x.error.code : null }));
        }
        return { results: out };
      }
    };
  } catch (e) { console.error('[fcm] init failed:', e.message); return null; }
}
module.exports = { createFcmSender, DEAD };
