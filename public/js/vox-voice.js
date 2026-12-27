/* VoxLiva voice client (parent page). Two modes, chosen by the server (POST /api/rooms/:id/voice):
   - 'livekit': real SFU audio (needs LIVEKIT_* on the server).
   - 'mesh'   : built-in browser-to-browser WebRTC (no paid service). Socket.IO only relays offer/answer/ICE (voice:signal);
                the audio itself flows peer-to-peer. The server decides who may speak (seated AND un-muted = voice:roster).
   Never touches markup. */
(function (w) {
  'use strict';
  var lk = null, room = null, mesh = null, hooked = false, starting = null, retry = 0, retryTimer = null;
  var st = { roomId: null, canPublish: false, wantMic: false, wantListen: true, seated: false, music: false, frameFx: false };
  var musicStream = null;   // the room's music player output (captured in the room page); mixed into what speakers send
  var lkMic = null, lkMicPending = null, lkMix = null, lkPublished = null, lkSyncing = null;
  var holder = null, lastErr = 0, restart = false;
  var lkUnpub = null, lkFails = 0;   // unpublish in flight; consecutive publish failures
  w.VoxVoice = { onError: null };

  function V() { return w.VoxApi; }
  function fail(msg) { var n = Date.now(); if (n - lastErr < 10000) return; lastErr = n; if (typeof w.VoxVoice.onError === 'function') { try { w.VoxVoice.onError(msg); } catch (e) { /* ignore */ } } }
  // Staging diagnostics: what this phone saw while publishing. No tokens, names or audio are sent.
  function report(ev, extra) {
    try {
      var p = room && room.localParticipant && room.localParticipant.permissions, e = room && room.engine && room.engine.pcManager;
      var info = { ev: ev, state: room && room.state, canPublish: st.canPublish, seated: st.seated, mic: st.wantMic,
        perm: p ? { publish: p.canPublish, sources: p.canPublishSources } : null, pc: e ? e.currentState : null };
      for (var k in (extra || {})) info[k] = extra[k];
      var sent = V().api('/api/voice/client-log', { method: 'POST', body: info }); if (sent && sent.catch) sent.catch(function () {});
    } catch (x) { /* diagnostics must never break voice */ }
  }
  function load() {
    if (w.LivekitClient) return Promise.resolve(w.LivekitClient);
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = '/vendor/livekit-client.umd.js';
      s.onload = function () { w.LivekitClient ? res(w.LivekitClient) : rej(new Error('Voice library missing')); };
      s.onerror = function () { rej(new Error('Voice library unavailable')); };
      document.head.appendChild(s);
    });
  }
  function box() { if (holder) return holder; holder = document.createElement('div'); holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden'; holder.setAttribute('aria-hidden', 'true'); document.body.appendChild(holder); return holder; }
  function connectFrameEffect(ctx, bus, dest, nodes, enabled) {
    bus.connect(dest);
    if (!enabled) return;
    // A restrained echo/space effect. It is deliberately applied to the mixed bus,
    // so both microphone speech and the room music player are processed for listeners.
    var delay = ctx.createDelay(1.0), feedback = ctx.createGain(), wet = ctx.createGain();
    delay.delayTime.value = 0.19; feedback.gain.value = 0.14; wet.gain.value = 0.16;
    bus.connect(delay); delay.connect(wet); wet.connect(dest); delay.connect(feedback); feedback.connect(delay);
    nodes.push(delay, feedback, wet);
  }
  function addMixSource(ctx, stream, gainValue, nodes) {
    if (!stream || !stream.getAudioTracks || !stream.getAudioTracks().some(function (t) { return t.readyState === 'live'; })) return null;
    var live = stream.getAudioTracks().filter(function (t) { return t.readyState === 'live'; });
    if (!live.length) return null;
    var source = ctx.createMediaStreamSource(new MediaStream(live)), gain = ctx.createGain();
    gain.gain.value = gainValue; source.connect(gain); nodes.push(source, gain); return gain;
  }
  function buildProcessedMix(ctx, micTrack, music, enabled) {
    var dest = ctx.createMediaStreamDestination(), nodes = [dest], bus = ctx.createGain();
    bus.gain.value = 1; nodes.push(bus);
    if (micTrack && micTrack.readyState === 'live') { var mg = addMixSource(ctx, new MediaStream([micTrack]), 1, nodes); if (mg) mg.connect(bus); }
    var mus = addMixSource(ctx, music, 0.9, nodes); if (mus) mus.connect(bus);
    connectFrameEffect(ctx, bus, dest, nodes, enabled);
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* browser gesture may be required */ }
    return { dest: dest, nodes: nodes, track: dest.stream.getAudioTracks()[0] };
  }
  function stopLiveKitAudio(roomOverride) {
    var r = roomOverride || room, old = lkPublished; lkPublished = null;
    if (old && r && r.localParticipant && r.localParticipant.unpublishTrack) {
      try { var p = r.localParticipant.unpublishTrack(old, false); if (p && p.catch) lkUnpub = p.catch(function () {}); } catch (e) { /* ignore */ }
    }
    if (lkMic) { try { lkMic.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } lkMic = null; }
    if (lkMix) { try { lkMix.ctx.close(); } catch (e) { /* ignore */ } lkMix = null; }
  }
  // Identity of what should be on air. Unchanged key = keep the published track (republishing on every UI update cut the audio).
  var lkKey = null;
  function audioKey() {
    var send = !!(st.canPublish && st.seated), m = send && !!st.music && musicStream && musicStream.getAudioTracks()[0];
    return (send && st.wantMic ? 'mic' : '-') + '|' + (m ? m.id : '-') + '|' + (st.frameFx ? 'fx' : 'dry');
  }
  function syncLiveKitAudio() {
    if (!room || !room.localParticipant || (room.state && room.state !== 'connected')) return Promise.resolve();   // connect() calls apply() when ready
    if (lkSyncing) return lkSyncing;
    var r = room, canSend = !!(st.canPublish && st.seated), wantMic = canSend && !!st.wantMic;
    var wantMusic = canSend && !!st.music && !!musicStream && musicStream.getAudioTracks && musicStream.getAudioTracks().some(function (t) { return t.readyState === 'live'; });
    if (!wantMic && !wantMusic) { stopLiveKitAudio(); return Promise.resolve(); }
    var want = audioKey();
    if (lkPublished && lkKey === want && lkPublished.readyState !== 'ended') return Promise.resolve();
    if (!wantMic && lkMic) { try { lkMic.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } lkMic = null; }
    var getMic = Promise.resolve(null);
    if (wantMic) {
      if (lkMic && lkMic.getAudioTracks().some(function (t) { return t.readyState === 'live'; })) getMic = Promise.resolve(lkMic);
      else if (lkMicPending) getMic = lkMicPending;
      else if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        lkMicPending = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }).then(function (m) { lkMicPending = null; if (room !== r || !st.wantMic) { m.getTracks().forEach(function (t) { t.stop(); }); return null; } lkMic = m; watchMic(m); return m; }, function (e) { lkMicPending = null; fail('মাইক্রোফোন ব্যবহারের অনুমতি পাওয়া যায়নি। অনুমতি দিন; মিউজিক মাইক্রোফোন ছাড়াও শেয়ার করা যাবে।'); return null; });
        getMic = lkMicPending;
      } else { fail('এই ব্রাউজারে মাইক্রোফোন সমর্থিত নয়।'); return Promise.resolve(); }
    }

    var run = getMic.then(function (mic) {
      if (room !== r) return;
      // Plain speech goes out as the raw mic track (no AudioContext, which can stay suspended = silence).
      var mixing = wantMusic || st.frameFx, ctx = null, dest = null, nodes = [], track = mic && mic.getAudioTracks()[0], raw = track;
      if (!raw && !wantMusic) return;   // microphone unavailable: nothing to publish
      var ready = Promise.resolve();
      if (mixing) {
        var AC = w.AudioContext || w.webkitAudioContext; if (!AC) { fail('এই ডিভাইসে অডিও মিক্সিং সমর্থিত নয়।'); return; }
        ctx = new AC();
        var mix = buildProcessedMix(ctx, track, wantMusic ? musicStream : null, st.frameFx);
        dest = mix.dest; nodes = mix.nodes; track = mix.track;
        if (ctx.state === 'suspended' && ctx.resume) ready = Promise.race([ctx.resume(), new Promise(function (res) { setTimeout(res, 800); })]).catch(function () {});
      }
      return ready.then(function () {
        // A suspended AudioContext sends silence. Without music, send the plain microphone instead.
        if (mixing && !wantMusic && raw && ctx.state === 'suspended') { try { ctx.close(); } catch (e) { /* ignore */ } mixing = false; track = raw; }
        var old = lkPublished; lkPublished = null;
        if (old) { try { var un = r.localParticipant.unpublishTrack(old, false); if (un && un.catch) lkUnpub = un.catch(function () {}); } catch (e) { /* ignore */ } }
        if (lkMix) { try { lkMix.ctx.close(); } catch (e) { /* ignore */ } }
        lkMix = mixing ? { ctx: ctx, dest: dest, track: track, nodes: nodes } : null;
        // Let an unpublish finish before publishing, so the two requests never overlap.
        return Promise.resolve(lkUnpub).then(function () {
          if (room !== r) return;
          var began = Date.now(); report('publish-start');
          return r.localParticipant.publishTrack(track, { name: 'VoxLiva Room Audio', source: (lk && lk.Track && lk.Track.Source && lk.Track.Source.Microphone) || 'microphone' }).then(function () {
            if (room === r) { lkPublished = track; lkKey = want; lkFails = 0; report('publish-ok', { ms: Date.now() - began }); } else { try { r.localParticipant.unpublishTrack(track, true); } catch (e) { /* ignore */ } }
          });
        });
      });
    }).catch(function (e) {
      if (room !== r || !(wantMic || wantMusic)) return;
      report('publish-fail', { error: String((e && e.message) || e).slice(0, 160), attempt: lkFails + 1 });
      fail((e && e.message) || 'Room audio could not be published');
      if (++lkFails <= 3) setTimeout(function () { if (room === r) syncLiveKitAudio(); }, 2000 * lkFails);
    }).then(function () {
      if (lkSyncing !== run) return;   // a newer connection owns the state now
      lkSyncing = null; if (room === r && audioKey() !== want) return syncLiveKitAudio();
    });   // state changed while publishing
    lkSyncing = run;
    return run;
  }
  // A phone call or another app can end the microphone track. Capture and publish a fresh one.
  function watchMic(m) {
    m.getAudioTracks().forEach(function (t) {
      if (!t.addEventListener) return;
      t.addEventListener('ended', function () {
        if (lkMic !== m) return;
        lkMic = null; lkKey = null; report('mic-ended');
        setTimeout(function () { syncLiveKitAudio(); }, 1000);
      });
    });
  }
  // True while the track we believe is on air still has a LiveKit publication.
  function stillPublished(r) {
    var pubs = r.localParticipant && r.localParticipant.trackPublications, found = false;
    if (!pubs || !pubs.forEach) return true;
    pubs.forEach(function (p) { if (p.track && p.track.mediaStreamTrack === lkPublished) found = true; });
    return found;
  }
  // A new LiveKit connection has published nothing, so forget everything that belonged to the old one.
  function resetPublish() {
    if (lkMic) { try { lkMic.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ } lkMic = null; }
    if (lkMix) { try { lkMix.ctx.close(); } catch (e) { /* ignore */ } lkMix = null; }
    lkPublished = null; lkKey = null; lkSyncing = null; lkMicPending = null; lkUnpub = null; lkFails = 0;
  }
  function apply() {
    if (!room) return;
    box().querySelectorAll('audio').forEach(function (a) { a.muted = !st.wantListen; });
    syncLiveKitAudio();
  }
  function drop() {
    clearTimeout(retryTimer); retryTimer = null;
    var r = room; room = null;
    if (r) { stopLiveKitAudio(r); try { r.disconnect(); } catch (e) { /* ignore */ } }
    resetPublish();
    meshStop();
    if (holder) holder.innerHTML = '';
  }
  function start() {
    if (starting) { restart = true; return starting; }
    var id = st.roomId; if (!id) return Promise.resolve();
    drop();
    starting = V().api('/api/rooms/' + encodeURIComponent(id) + '/voice', { method: 'POST', body: {} }).then(function (r) {
      var info = r && r.voice; if (!info) throw new Error('ভয়েস সেবা বর্তমানে পাওয়া যাচ্ছে না।');
      if (info.mode === 'mesh') return meshStart(info, id);
      if (!info.url || !info.token) throw new Error('ভয়েস সেবা বর্তমানে পাওয়া যাচ্ছে না।');
      return load().then(function (L) {
        if (st.roomId !== id) return;
        lk = L; st.canPublish = !!info.canPublish;
        var rm = new L.Room({ adaptiveStream: true, dynacast: true });
        // An empty iceServers list would replace LiveKit Cloud's own STUN/TURN servers, so pass it only when it has entries.
        var connectOpts = info.iceServers && info.iceServers.length ? { rtcConfig: { iceServers: info.iceServers } } : undefined;
        room = rm;
        rm.on(L.RoomEvent.TrackSubscribed, function (track) {
          if (room !== rm || !track || track.kind !== (L.Track && L.Track.Kind ? L.Track.Kind.Audio : 'audio')) return;
          var el = track.attach(); el.muted = !st.wantListen; el.autoplay = true; el.playsInline = true; el.setAttribute('playsinline',''); el.setAttribute('data-vox-remote-audio','1'); box().appendChild(el); bindUnlock(); report('remote-audio'); var play = el.play && el.play(); if (play && play.catch) play.catch(function () { report('play-blocked'); fail('রুমের অডিও শুনতে স্ক্রিনে একবার ট্যাপ করুন।'); });
        });
        rm.on(L.RoomEvent.TrackUnsubscribed, function (track) { try { track.detach().forEach(function (e) { e.remove(); }); } catch (e) { /* ignore */ } });
        rm.on(L.RoomEvent.Reconnecting, function () { fail('সংযোগ পুনঃস্থাপন হচ্ছে…'); });
        rm.on(L.RoomEvent.Reconnected, function () {
          if (room !== rm) return;
          retry = 0; lkFails = 0;
          if (lkPublished && !stillPublished(rm)) lkPublished = null;   // the SDK could not republish it
          apply();
        });
        // The server removed our track (seat muted). Forget it, so it is published again once permission returns.
        // During a reconnect the SDK unpublishes and republishes by itself: leave that alone.
        if (L.RoomEvent.LocalTrackUnpublished) rm.on(L.RoomEvent.LocalTrackUnpublished, function (pub) {
          if (room !== rm || (rm.state && rm.state !== 'connected')) return;
          if (lkPublished && pub && pub.track && pub.track.mediaStreamTrack === lkPublished) lkPublished = null;
        });
        if (L.RoomEvent.ParticipantPermissionsChanged) rm.on(L.RoomEvent.ParticipantPermissionsChanged, function (_previous, participant) {
          if (room !== rm || participant !== rm.localParticipant) return;
          var p = participant.permissions;
          if (p && p.canPublish) { lkFails = 0; apply(); }
        });
        rm.on(L.RoomEvent.Disconnected, function (reason) {
          if (room === rm) report('disconnected', { reason: reason });
          if (room !== rm) return; room = null; resetPublish();
          if (st.roomId === id) { var wait = Math.min(15000, 1000 * Math.pow(2, retry++)); retryTimer = setTimeout(function () { start().catch(function () { /* retried */ }); }, wait); }
        });
        return rm.connect(info.url, info.token, connectOpts).then(function () { retry = 0; report('connected'); apply(); });
      });
    }).catch(function (e) { fail((e && e.message) || 'ভয়েস সংযোগ করা যায়নি। আবার চেষ্টা করা হচ্ছে…'); if (st.roomId === id) { var wait = Math.min(15000, 1000 * Math.pow(2, retry++)); retryTimer = setTimeout(function () { start().catch(function () { /* retried */ }); }, wait); } })
      .then(done, done);
    function done() { starting = null; if (restart) { restart = false; if (st.roomId) start(); } }
    return starting;
  }

  /* ------------------------------ built-in mesh voice ------------------------------ */
  // Pair roles are deterministic (smaller id = initiator), so offers never collide. A peer link exists only when at least one
  // side is a speaker: speakers connect to every member, listeners connect to speakers only.
  function R() { return w.VoxRoom; }
  function sendSig(to, data) { return R().emit('voice:signal', { to: to, data: data }).catch(function () { /* peer left; roster refresh cleans up */ }); }
  function speakerSet() { return mesh && mesh.roster ? mesh.roster.speakers : []; }
  function iAmSpeaker() { return !!(mesh && mesh.roster && mesh.roster.speakers.indexOf(mesh.roster.me) !== -1); }
  function wantsMic() { return iAmSpeaker() && st.wantMic && st.seated; }
  function wantsMusic() { return !!(st.music && musicStream && st.seated && iAmSpeaker()); }
  function wantsSend() { return wantsMic() || wantsMusic(); }
  // Mic + music mixed into ONE track (peers have a single audio sender). Rebuilt only when the mic track changes.
  function mixTrack(micTrack) {
    var music = wantsMusic() ? musicStream : null;
    var musicId = music && music.getAudioTracks()[0] ? music.getAudioTracks()[0].id : '-';
    var key = (micTrack ? micTrack.id : '-') + '|' + musicId + '|' + (st.frameFx ? 'fx' : 'dry');
    if (mesh.mix && mesh.mix.key === key) { try { if (mesh.mix.ctx.state === 'suspended') mesh.mix.ctx.resume(); } catch (e) { /* ignore */ } return mesh.mix.track; }
    try {
      var AC = w.AudioContext || w.webkitAudioContext; if (!AC) return micTrack;
      var ctx = mesh.mix ? mesh.mix.ctx : new AC();
      if (mesh.mix) mesh.mix.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* ignore */ } });
      var mix = buildProcessedMix(ctx, micTrack, music, st.frameFx);
      mesh.mix = { ctx: ctx, dest: mix.dest, key: key, nodes: mix.nodes, track: mix.track };
      return mesh.mix.track;
    } catch (e) { return micTrack; }   // fallback keeps microphone speech available on unsupported devices
  }
  function outTrack() {
    if (!mesh) return null;
    var micTrack = wantsMic() && mesh.mic ? mesh.mic.getAudioTracks()[0] || null : null;
    var musicOn = wantsMusic();
    if (musicOn || (st.frameFx && micTrack)) return mixTrack(micTrack);
    if (mesh.mix) { mesh.mix.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* ignore */ } }); try { mesh.mix.ctx.close(); } catch (e) { /* ignore */ } mesh.mix = null; }
    return micTrack;
  }

  function micStop() {
    if (!mesh || !mesh.mic) return;
    try { mesh.mic.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
    mesh.mic = null;
  }
  function micEnsure() {
    if (!mesh) return Promise.resolve(null);
    if (!wantsMic()) { if (!iAmSpeaker()) micStop(); else if (mesh.mic) mesh.mic.getAudioTracks().forEach(function (t) { t.enabled = false; }); return Promise.resolve(null); }
    if (mesh.mic && mesh.mic.getAudioTracks().some(function (t) { return t.readyState === 'live'; })) { mesh.mic.getAudioTracks().forEach(function (t) { t.enabled = true; }); return Promise.resolve(mesh.mic); }
    if (mesh.micPending) return mesh.micPending;
    var m = mesh;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('এই ব্রাউজারে মাইক্রোফোন সমর্থিত নয়।'); return Promise.resolve(null); }
    m.micPending = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }).then(function (stream) {
      m.micPending = null;
      if (mesh !== m || !wantsMic()) { stream.getTracks().forEach(function (t) { t.stop(); }); return null; }
      m.mic = stream; return stream;
    }, function () { m.micPending = null; fail('Microphone permission denied — allow the microphone to speak'); return null; });
    return m.micPending;
  }
  function attachMic() {
    if (!mesh) return;
    var track = outTrack();
    Object.keys(mesh.peers).forEach(function (id) {
      var p = mesh.peers[id]; if (!p.tr || !p.tr.sender) return;
      if (p.sentTrack === track) return; p.sentTrack = track;
      try { var pr = p.tr.sender.replaceTrack(track); if (pr && pr.catch) pr.catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
    });
  }
  function shouldPlay(id) { return st.wantListen && speakerSet().indexOf(id) !== -1; }
  // Browsers may block audio until the person taps. The room screen is an <iframe>, so a tap INSIDE it never reaches this document:
  // listen on this window AND on every same-origin iframe, and keep trying until the audio really plays.
  var unlockBound = false;
  function resumeAudio() {
    try { box().querySelectorAll('audio').forEach(function (a) { if (a.paused) { var pr = a.play(); if (pr && pr.catch) pr.catch(function () { /* still blocked: next tap retries */ }); } }); } catch (e) { /* ignore */ }
    try { if (mesh && mesh.mix && mesh.mix.ctx && mesh.mix.ctx.state === 'suspended') mesh.mix.ctx.resume(); } catch (e) { /* ignore */ }
    try { if (lkMix && lkMix.ctx && lkMix.ctx.state === 'suspended') lkMix.ctx.resume(); } catch (e) { /* ignore */ }
    try { if (room && room.startAudio) room.startAudio().catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }
  function bindUnlock() {
    if (unlockBound) return; unlockBound = true;
    var evs = ['pointerdown', 'touchstart', 'click', 'keydown'];
    function bindTo(win) { try { evs.forEach(function (n) { win.addEventListener(n, resumeAudio, { capture: true, passive: true }); }); } catch (e) { /* cross-origin frame */ } }
    bindTo(w);
    try { Array.prototype.forEach.call(w.document.querySelectorAll('iframe'), function (f) { try { if (f.contentWindow && f.contentWindow.document) bindTo(f.contentWindow); } catch (e) { /* cross-origin */ } }); } catch (e) { /* ignore */ }
    // an iframe loaded later (the room page) is bound as soon as it exists
    try { w.document.addEventListener('load', function (ev) { var t = ev.target; if (t && t.tagName === 'IFRAME') { try { bindTo(t.contentWindow); } catch (e) { /* ignore */ } } }, true); } catch (e) { /* ignore */ }
  }
  function playEl(el) {
    bindUnlock();
    var pr = el.play && el.play();
    if (pr && pr.catch) pr.catch(function () { fail('রুমের অডিও শুনতে স্ক্রিনে একবার ট্যাপ করুন।'); });
  }
  w.VoxVoice.resume = resumeAudio;
  function syncAudio() {
    if (!mesh) return;
    Object.keys(mesh.peers).forEach(function (id) { var p = mesh.peers[id]; if (p.el) p.el.muted = !shouldPlay(id); });
  }
  function peerClose(id) {
    if (!mesh) return; var p = mesh.peers[id]; if (!p) return; delete mesh.peers[id];
    try { p.pc.onicecandidate = p.pc.ontrack = p.pc.onnegotiationneeded = p.pc.onconnectionstatechange = null; p.pc.close(); } catch (e) { /* ignore */ }
    if (p.el) { try { p.el.srcObject = null; p.el.remove(); } catch (e) { /* ignore */ } }
    clearTimeout(p.dropTimer);
  }
  function peerOpen(id, initiator) {
    var p = { id: id, initiator: initiator, pc: new RTCPeerConnection({ iceServers: mesh.info.iceServers || [] }), tr: null, el: null, pend: [], sentTrack: undefined, dropTimer: null };
    mesh.peers[id] = p; var pc = p.pc;
    pc.onicecandidate = function (ev) { if (ev.candidate) sendSig(id, { c: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate }); };
    pc.ontrack = function (ev) {
      if (p.el) return;
      var el = document.createElement('audio'); el.autoplay = true; el.playsInline = true; el.setAttribute('playsinline', ''); el.setAttribute('data-vox-remote-audio', '1'); el.setAttribute('data-peer', id);
      el.srcObject = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]); el.muted = !shouldPlay(id);
      box().appendChild(el); p.el = el; playEl(el);
    };
    pc.onconnectionstatechange = function () {
      clearTimeout(p.dropTimer);
      if (pc.connectionState === 'failed') {
        if (mesh && mesh.peers[id] === p) {
          try { console.warn('[VoxLiva voice] peer ' + id + ' failed: the network blocked direct audio (a TURN server or LiveKit is needed for this network)'); } catch (e) { /* ignore */ }
          fail('ভয়েস সংযোগ হচ্ছে না, আবার চেষ্টা করা হচ্ছে…'); peerClose(id); meshRefresh();
        }
      } else if (pc.connectionState === 'disconnected') {
        if (p.initiator && typeof pc.restartIce === 'function') setTimeout(function () { try { if (mesh && mesh.peers[id] === p && pc.connectionState === 'disconnected') pc.restartIce(); } catch (e) { /* ignore */ } }, 2000);
        p.dropTimer = setTimeout(function () { if (mesh && mesh.peers[id] === p && pc.connectionState !== 'connected') { peerClose(id); meshRefresh(); } }, 8000);
      }
    };
    if (initiator) {
      p.tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.onnegotiationneeded = function () {
        pc.setLocalDescription().then(function () { return sendSig(id, { d: pc.localDescription.toJSON ? pc.localDescription.toJSON() : { type: pc.localDescription.type, sdp: pc.localDescription.sdp } }); }).catch(function () { /* retried by the periodic refresh */ });
      };
    }
    return p;
  }
  function flush(p) { var q = p.pend; p.pend = []; q.forEach(function (c) { p.pc.addIceCandidate(c).catch(function () { /* ignore stale candidate */ }); }); }
  function meshSignal(d) {
    if (!mesh || !d || String(d.roomId) !== mesh.id || !d.from || !d.data) return;
    var from = String(d.from), data = d.data, p = mesh.peers[from];
    var handle = function () {
      if (!mesh) return; p = mesh.peers[from];
      if (data.d && data.d.type === 'offer') {
        if (p && p.initiator) { peerClose(from); p = null; }                 // the other side restarted: answer on a fresh connection
        if (!p) { if (desired().indexOf(from) === -1) return; p = peerOpen(from, false); }
        var pc = p.pc;
        pc.setRemoteDescription(data.d).then(function () {
          p.tr = pc.getTransceivers().filter(function (t) { return t.receiver && t.receiver.track && t.receiver.track.kind === 'audio'; })[0] || null;
          if (p.tr) { try { p.tr.direction = 'sendrecv'; } catch (e) { /* ignore */ } }
          flush(p); return micEnsure();
        }).then(function () { attachMic(); return pc.setLocalDescription(); })
          .then(function () { return sendSig(from, { d: pc.localDescription.toJSON ? pc.localDescription.toJSON() : { type: pc.localDescription.type, sdp: pc.localDescription.sdp } }); })
          .catch(function () { peerClose(from); });
      } else if (data.d && data.d.type === 'answer') {
        if (p && p.initiator && p.pc.signalingState === 'have-local-offer') p.pc.setRemoteDescription(data.d).then(function () { flush(p); }).catch(function () { peerClose(from); });
      } else if (data.c) {
        if (!p) return;
        if (p.pc.remoteDescription) p.pc.addIceCandidate(data.c).catch(function () { /* ignore */ }); else p.pend.push(data.c);
      }
    };
    if (!p && data.d && data.d.type === 'offer' && desired().indexOf(from) === -1) { meshRefresh().then(handle); return; } // roster may be stale: ask the server first
    handle();
  }
  function desired() {
    if (!mesh || !mesh.roster) return [];
    var r = mesh.roster, me = r.me, mine = iAmSpeaker(), max = mesh.info.maxPeers || 20, maxSp = mesh.info.maxSpeakers || 6;
    var out = (r.members || []).filter(function (id) { return id !== me; });
    if (!mine) out = out.filter(function (id) { return r.speakers.indexOf(id) !== -1; }).slice(0, maxSp);
    return out.sort().slice(0, max);
  }
  function reconcile() {
    if (!mesh || !mesh.roster) return Promise.resolve();
    var m = mesh, want = desired();
    return micEnsure().then(function () {
      if (mesh !== m) return;
      Object.keys(m.peers).forEach(function (id) { if (want.indexOf(id) === -1) peerClose(id); });
      want.forEach(function (id) { if (!m.peers[id] && m.roster.me < id) peerOpen(id, true); }); // smaller id initiates; the other side answers
      attachMic(); syncAudio();
    });
  }
  function meshRefresh() {
    if (!mesh) return Promise.resolve();
    var m = mesh; if (m.refreshing) return m.refreshing;
    m.refreshing = R().emit('voice:roster', {}).then(function (r) {
      m.refreshing = null; if (mesh !== m) return;
      m.roster = { me: String(r.me), members: (r.members || []).map(String), speakers: (r.speakers || []).map(String) };
      return reconcile();
    }, function () { m.refreshing = null; });
    return m.refreshing;
  }
  // Network came back / app returned to the foreground: drop peers that are not connected so the next roster pass rebuilds them (faster than waiting for the 6s timer + ICE timeout).
  function meshNetBack() {
    var m = mesh; if (!m) return;
    Object.keys(m.peers).forEach(function (id) { var p = m.peers[id]; try { var st = p && p.pc && p.pc.connectionState; if (st && st !== 'connected' && st !== 'connecting' && st !== 'new') peerClose(id); } catch (e) { /* ignore */ } });
    meshRefresh();
  }
  if (typeof w.addEventListener === 'function' && !w.__voxNetHook) {
    w.__voxNetHook = true;
    function recoverVoiceTransport() {
      meshNetBack(); resumeAudio();
      // LiveKit's own reconnect is preferred while it is active. If it is already disconnected
      // (e.g. Android resumed after a long background suspension), fetch a fresh server token.
      if (st.roomId && !mesh && room && lk && lk.ConnectionState && room.state === lk.ConnectionState.Disconnected) {
        start().catch(function () { /* start() schedules bounded exponential retry */ });
      } else if (st.roomId && !mesh && !room && !starting) {
        start().catch(function () { /* start() schedules bounded exponential retry */ });
      } else if (room && !mesh) {
        lkFails = 0; apply();   // publish again if earlier attempts gave up while offline or in the background
      }
    }
    w.addEventListener('online', recoverVoiceTransport);
    try { w.document.addEventListener('visibilitychange', function () { if (!w.document.hidden) recoverVoiceTransport(); }); } catch (e) { /* ignore */ }
  }
  function meshApply(seatChanged) {
    if (!mesh) return;
    if (seatChanged) { meshRefresh(); return; }  // the server roster is authoritative; mic/speaker toggles are local
    micEnsure().then(function () { attachMic(); syncAudio(); });
  }
  function meshStart(info, id) {
    if (typeof RTCPeerConnection !== 'function') throw new Error('এই ব্রাউজারে ভয়েস সমর্থিত নয়।');
    meshStop();
    var m = mesh = { id: String(id), info: info, roster: null, peers: {}, mic: null, micPending: null, refreshing: null, timer: null };
    if (!hooked) { hooked = true; R().on('voice:signal', function (d) { meshSignal(d); }); R().on('voice:roster-changed', function (d) {
      // The server now pushes the roster itself: apply it directly (no round trip per listener). Fallback: ask the server.
      if (mesh && mesh.roster && d && Array.isArray(d.members) && Array.isArray(d.speakers)) { mesh.roster = { me: mesh.roster.me, members: d.members.map(String), speakers: d.speakers.map(String) }; reconcile(); } else meshRefresh();
    }); }
    m.timer = setInterval(function () { meshRefresh(); }, 6000);
    return meshRefresh().then(function () { if (mesh === m && !m.roster) throw new Error('Voice roster unavailable'); retry = 0; });
  }
  function meshStop() {
    var m = mesh; if (!m) return; clearInterval(m.timer);
    Object.keys(m.peers).forEach(function (id) { peerClose(id); });
    micStop(); if (m.mix) { try { m.mix.ctx.close(); } catch (e) { /* ignore */ } } mesh = null;
    if (holder) holder.innerHTML = '';
  }
  // Called by the room bridge whenever seat/mic/speaker state changes.
  w.VoxVoice.sync = function (s) {
    var id = String(s.roomId || ''); if (!id) return;
    var changedRoom = st.roomId !== id, changedSeat = st.seated !== !!s.seated, changedFx = st.frameFx !== !!s.frameFx;
    st.roomId = id; st.seated = !!s.seated; st.wantMic = !!s.mic; st.wantListen = s.listen !== false; st.music = !!s.music; st.frameFx = !!s.frameFx;
    if (changedRoom) { retry = 0; start(); return; }
    if (mesh) { meshApply(changedSeat || changedFx); return; }   // rebuild the outgoing track when the equipped frame changes
    if (!room) { retry = 0; start(); return; }
    if (changedSeat) { start(); return; } // new token: the server decides publish permission from the seat
    if (st.seated && st.wantMic && !st.canPublish && Date.now() - (st.lastTokenRefresh || 0) > 4000) { st.lastTokenRefresh = Date.now(); start(); return; } // seat was un-muted after the token was issued
    if (changedFx) { apply(); return; }
    apply();
  };
  w.VoxVoice.setMusicStream = function (stream) { musicStream = stream || null; if (mesh) meshApply(false); else apply(); };
  w.VoxVoice.stop = function () { st.roomId = null; st.seated = false; st.wantMic = false; st.music = false; st.canPublish = false; retry = 0; drop(); };
})(window);
