'use strict';
// LiveKit voice: access tokens are plain HS256 JWTs, so no SDK is needed (works on Termux without native builds).
// Permission is decided by the SERVER from seat state: only a seated, un-muted user may publish audio.
const crypto = require('crypto');
const b64u = (b) => Buffer.from(b).toString('base64url');

class VoiceError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

function signJwt(payload, secret) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

function createVoiceService({ config, fetchImpl = (typeof fetch === 'function' ? fetch : null), now = () => Date.now(), logger = console }) {
  const v = config.voice;
  const configured = () => !!(v.livekitUrl && v.livekitKey && v.livekitSecret);
  const roomName = (publicId) => `room-${publicId}`;

  function accessToken({ identity, name, grants, ttl }) {
    const t = Math.floor(now() / 1000);
    return signJwt({ iss: v.livekitKey, sub: identity, name: name || identity, nbf: t - 5, iat: t, exp: t + ttl, jti: crypto.randomUUID(), video: grants }, v.livekitSecret);
  }

  function iceServers(userKey) {
    const urls = v.turnUrls || []; if (!urls.length) return [];
    if (v.turnSecret) { // coturn REST API style, time-limited
      const exp = Math.floor(now() / 1000) + 3600; const username = `${exp}:${userKey}`;
      return [{ urls, username, credential: crypto.createHmac('sha1', v.turnSecret).update(username).digest('base64') }];
    }
    if (v.turnUsername && v.turnCredential) return [{ urls, username: v.turnUsername, credential: v.turnCredential }];
    return [];
  }

  const DEFAULT_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
  // Built-in mesh voice (browser-to-browser WebRTC). Works without any paid service: STUN always, TURN when configured.
  const useLivekit = () => configured() && (v.provider || 'livekit') !== 'mesh';
  function verifyWebhook(authorization, rawBody) {
    if (!configured() || typeof authorization !== 'string' || !Buffer.isBuffer(rawBody)) return null;
    const match = /^Bearer\s+([A-Za-z0-9_.-]+)$/.exec(authorization);
    if (!match) return null;
    const parts = match[1].split('.'); if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (!header || header.alg !== 'HS256' || claims.iss !== v.livekitKey) return null;
      const expected = crypto.createHmac('sha256', v.livekitSecret).update(parts[0] + '.' + parts[1]).digest();
      const actual = Buffer.from(parts[2], 'base64url');
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
      const seconds = Math.floor(now() / 1000);
      if (!Number.isFinite(claims.exp) || claims.exp <= seconds || (claims.nbf != null && claims.nbf > seconds + 5)) return null;
      const digest = crypto.createHash('sha256').update(rawBody).digest('hex');
      if (typeof claims.sha256 !== 'string' || claims.sha256 !== digest) return null;
      return claims;
    } catch (_) { return null; }
  }
  function meshIce(userKey) {
    const stun = (v.stunUrls && v.stunUrls.length ? v.stunUrls : DEFAULT_STUN);
    return [{ urls: stun.slice() }].concat(iceServers(userKey));
  }
  // Signed RoomService requests. These are server-only; the API secret never leaves this process.
  async function roomService(method, publicRoomId, body) {
    if (!configured() || !fetchImpl) return false;
    const base = v.livekitUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/$/, '');
    const admin = accessToken({ identity: 'voxliva-server', ttl: 60, grants: { room: roomName(publicRoomId), roomAdmin: true } });
    try {
      const r = await fetchImpl(`${base}/twirp/livekit.RoomService/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
        body: JSON.stringify(Object.assign({ room: roomName(publicRoomId) }, body || {}))
      });
      return r.ok;
    } catch (e) { logger.warn && logger.warn(`[voice] ${method} failed:`, e.message); return false; }
  }

  return {
    configured, roomName, iceServers, useLivekit, verifyWebhook,
    meshInfo({ user, canPublish }) {
      return { mode: 'mesh', canPublish: !!canPublish, iceServers: meshIce(user.public_id), maxSpeakers: v.meshMaxSpeakers || 6, maxPeers: v.meshMaxPeers || 20 };
    },
    // canPublish=true only for an un-muted seat holder; everyone else listens.
    joinInfo({ publicRoomId, user, canPublish }) {
      if (!configured()) throw new VoiceError('voice_unavailable', 'Voice service is not configured', 503);
      // LiveKit room tokens are deliberately short-lived; never let an env typo create long-lived room credentials.
      const requestedTtl = Number(v.tokenTtlSeconds) || 300;
      const ttl = Math.min(600, Math.max(60, Math.floor(requestedTtl)));
      // LiveKit matches token source names case-sensitively: 'MICROPHONE' is silently refused and publishTrack times out.
      const token = accessToken({ identity: user.public_id, name: user.display_name, ttl,
        grants: { room: roomName(publicRoomId), roomJoin: true, canSubscribe: true, canPublish: !!canPublish, canPublishSources: canPublish ? ['microphone'] : [], canPublishData: false } });
      return { mode: 'livekit', url: v.livekitUrl, token, canPublish: !!canPublish, expiresIn: ttl, iceServers: iceServers(user.public_id) };
    },
    roomService,
    // Revoke publishing immediately for a connected participant. Seat state remains authoritative in PostgreSQL.
    async setPublish(publicRoomId, identity, canPublish) {
      return roomService('UpdateParticipant', publicRoomId, { identity, permission: { can_subscribe: true, can_publish: !!canPublish, can_publish_sources: canPublish ? ['MICROPHONE'] : [], can_publish_data: false } });
    },
    // Remove a kicked/room-banned participant from the SFU, not merely from the Socket.IO room.
    async removeParticipant(publicRoomId, identity) {
      if (!identity) return false;
      return roomService('RemoveParticipant', publicRoomId, { identity });
    },
    // Optional targeted track mute, useful when a server-side moderation action needs an immediate track-level mute.
    async mutePublishedTrack(publicRoomId, identity, trackSid, muted = true) {
      if (!identity || !trackSid) return false;
      return roomService('MutePublishedTrack', publicRoomId, { identity, track_sid: trackSid, muted: !!muted });
    }
  };
}
module.exports = { createVoiceService, VoiceError, signJwt };
