'use strict';
// Firebase ID-token verification via firebase-admin (optional dependency). Returns null if not configured.
function createFirebaseVerifier(config, injectedAdmin = null) {
  let raw = config.firebaseBase64 ? Buffer.from(config.firebaseBase64, 'base64').toString('utf8') : config.firebaseJson;
  let admin = injectedAdmin;
  try {
    let sa;
    if (raw) sa = JSON.parse(raw);
    else if (config.googleCredentialsPath) sa = JSON.parse(require('fs').readFileSync(config.googleCredentialsPath, 'utf8'));
    else if (config.firebaseClientEmail && config.firebasePrivateKey && config.firebaseProjectId) sa = { type: 'service_account', project_id: config.firebaseProjectId, client_email: config.firebaseClientEmail, private_key: config.firebasePrivateKey, token_uri: 'https://oauth2.googleapis.com/token' };
    else return null;
    const expected = config.firebaseProjectId;
    if (!expected || sa.project_id !== expected) {
      console.error('[firebase] service-account project does not match FIREBASE_PROJECT_ID; Google login disabled');
      return null;
    }
    if (!admin) admin = require('firebase-admin');
    if (!injectedAdmin && !admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa), projectId: expected });
    return async (idToken) => {
      const d = await admin.auth().verifyIdToken(idToken, true);
      // verifyIdToken checks signature/revocation; explicit audience/issuer checks keep project binding visible and testable.
      if (d.aud !== expected || d.iss !== `https://securetoken.google.com/${expected}`) {
        const err = new Error('Firebase token belongs to a different project'); err.code = 'firebase_project_mismatch'; throw err;
      }
      const provider = d.firebase && d.firebase.sign_in_provider;
      if (provider !== 'google.com') {
        const err = new Error('A Google sign-in is required'); err.code = 'google_account_required'; throw err;
      }
      if (!d.uid || typeof d.uid !== 'string' || d.uid.length > 128) throw new Error('Invalid Firebase UID');
      // Identity is the Firebase UID. Email verification is a separate trust attribute: an unverified address is never passed on.
      const email = d.email_verified === true ? String(d.email || '').trim().toLowerCase() : '';
      return { uid: d.uid, email: email || null, email_verified: !!email, phone_number: d.phone_number || null,
        name: d.name || null, picture: d.picture || null };
    };
  } catch (e) { console.error('[firebase] init failed:', e.message); return null; }
}
module.exports = { createFirebaseVerifier };
