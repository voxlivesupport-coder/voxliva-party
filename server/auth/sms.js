'use strict';
// SMS sender. Adapted from the old PingPong gateway design. Never reports success unless delivery
// to the provider actually succeeded. Returns null when no provider is configured (=> OTP disabled).
const { execFile } = require('child_process');

function createSmsSender(config, { fetchImpl = globalThis.fetch, execFileImpl = execFile } = {}) {
  if (config.smsProvider === 'termux') {
    return {
      mode: 'termux',
      send: (to, message) => new Promise((resolve, reject) => {
        execFileImpl('termux-sms-send', ['-n', String(to), String(message)], { timeout: 15000 }, (err) => (err ? reject(new Error('termux-sms-send failed')) : resolve({ success: true })));
      })
    };
  }
  if (config.smsProvider === 'http' && config.smsGatewayUrl) {
    return {
      mode: 'http',
      async send(to, message) {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
        try {
          const headers = { 'content-type': 'application/json', accept: 'application/json' };
          if (config.smsGatewayToken) headers.authorization = `Bearer ${config.smsGatewayToken}`;
          const r = await fetchImpl(config.smsGatewayUrl, { method: 'POST', headers, signal: ctl.signal, body: JSON.stringify({ to, message, channel: 'sms' }) });
          let d = {}; try { d = await r.json(); } catch (_) { /* non-JSON body */ }
          if (!r.ok || d.success === false) throw new Error(`SMS gateway rejected (HTTP ${r.status})`);
          return { success: true };
        } finally { clearTimeout(t); }
      }
    };
  }
  return null;
}
module.exports = { createSmsSender };
