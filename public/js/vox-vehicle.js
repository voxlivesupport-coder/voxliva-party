/* VoxLiva vehicle entry effects.
   Renders the selected, server-authoritative vehicle animation in a viewport-fitted,
   true screen-centred layer. Audio is decoded separately for mobile browser reliability. */
(function (w, d) {
  'use strict';
  var SRC = ['/js/svga.min.js', 'https://cdn.jsdelivr.net/npm/svgaplayerweb@2.3.2/build/svga.min.js'];
  var libP = null, queue = [], busy = false, parsed = {}, audioCtx = null;

  function unlockAudio() {
    try {
      var C = w.AudioContext || w.webkitAudioContext;
      if (!C) return;
      if (!audioCtx) audioCtx = new C();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    } catch (e) { /* browser may not expose Web Audio */ }
  }
  function loadScript(src) {
    return new Promise(function (ok, no) {
      var s = d.createElement('script'); s.src = src; s.async = true;
      s.onload = ok; s.onerror = function () { no(new Error('load failed: ' + src)); };
      d.head.appendChild(s);
    });
  }
  function lib() {
    if (w.SVGA && w.SVGA.Player && w.SVGA.Parser) return Promise.resolve(w.SVGA);
    if (libP) return libP;
    var i = 0;
    function next() {
      if (i >= SRC.length) return Promise.reject(new Error('SVGA player could not be loaded'));
      return loadScript(SRC[i++]).then(function () {
        if (!(w.SVGA && w.SVGA.Player && w.SVGA.Parser)) throw new Error('SVGA global missing');
        return w.SVGA;
      }, next);
    }
    libP = next(); libP.catch(function () { libP = null; });
    return libP;
  }

  // Unlock sound on a real user gesture; room-entry itself may arrive over Socket.IO.
  ['pointerdown', 'touchend', 'click'].forEach(function (t) { d.addEventListener(t, unlockAudio, true); });

  // SVGA audio is extracted and played with Web Audio because embedded player audio
  // is unreliable on some Android browsers. The animation remains independent of audio.
  function fields(b) {
    var i = 0, out = [];
    function num() {
      var r = 0, m = 1, c;
      do { if (i >= b.length) throw new Error('invalid protobuf'); c = b[i++]; r += (c & 127) * m; m *= 128; } while (c > 127);
      return r;
    }
    while (i < b.length) {
      var k = num(), t = k % 8, f = Math.floor(k / 8);
      if (t === 0) num();
      else if (t === 2) { var n = num(); if (n < 0 || i + n > b.length) throw new Error('invalid protobuf length'); out.push([f, b.subarray(i, i + n)]); i += n; }
      else if (t === 5) i += 4;
      else if (t === 1) i += 8;
      else break;
    }
    return out;
  }
  function readAudio(url) {
    if (!w.DecompressionStream || !audioCtx) return Promise.resolve(null);
    return fetch(url, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return new Response(r.body.pipeThrough(new w.DecompressionStream('deflate'))).arrayBuffer(); })
      .then(function (buf) {
        var top = fields(new Uint8Array(buf)), text = new TextDecoder(), keys = [], files = {};
        top.forEach(function (x) {
          if (x[0] === 5) fields(x[1]).forEach(function (y) { if (y[0] === 1) keys.push(text.decode(y[1])); });
          if (x[0] === 3) {
            var k = null, v = null;
            fields(x[1]).forEach(function (y) { if (y[0] === 1) k = text.decode(y[1]); if (y[0] === 2) v = y[1]; });
            if (k && v) files[k] = v;
          }
        });
        var mp3 = keys.map(function (k) { return files[k]; }).filter(Boolean)[0];
        return mp3 ? mp3.slice().buffer : null;
      })
      .then(function (mp3) {
        if (!mp3 || !audioCtx) return null;
        return new Promise(function (ok, no) { audioCtx.decodeAudioData(mp3, ok, no); });
      })
      .catch(function (e) { console.warn('[VoxVehicle] sound unavailable', e); return null; });
  }
  function validUrl(u) {
    return typeof u === 'string' && /^\/assets\/(vehicles\/[a-z0-9_\-]+|svga\/[0-9a-f]{32})\.svga$/.test(u);
  }
  function warn(msg) {
    try {
      console.warn('[VoxVehicle] ' + msg);
      var b = d.createElement('div');
      b.textContent = 'Vehicle effect: ' + msg;
      b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:2147483001;background:#000c;color:#fff;font:13px system-ui;padding:10px 12px;border-radius:12px;pointer-events:none;text-align:center';
      d.body.appendChild(b);
      setTimeout(function () { try { b.remove(); } catch (e) {} }, 5000);
    } catch (e) {}
  }

  // Fit the source aspect ratio inside the visible viewport, always around its centre.
  function fitStage(stage, vw, vh) {
    var sw = Math.max(1, Number(vw) || 1), sh = Math.max(1, Number(vh) || 1);
    var ww = Math.max(1, w.visualViewport ? w.visualViewport.width : w.innerWidth);
    var wh = Math.max(1, w.visualViewport ? w.visualViewport.height : w.innerHeight);
    var scale = Math.min(ww / sw, wh / sh);
    stage.style.position = 'absolute';
    stage.style.left = '50%';
    stage.style.top = '50%';
    stage.style.width = sw + 'px';
    stage.style.height = sh + 'px';
    stage.style.transformOrigin = '50% 50%';
    stage.style.transform = 'translate(-50%,-50%) scale(' + scale + ')';
    stage.style.overflow = 'hidden';
    var canvases = stage.querySelectorAll('canvas');
    for (var i = 0; i < canvases.length; i++) {
      canvases[i].style.setProperty('display', 'block', 'important');
      canvases[i].style.setProperty('width', '100%', 'important');
      canvases[i].style.setProperty('height', '100%', 'important');
    }
  }

  function runOne(url, done) {
    var box = d.createElement('div'), stage = d.createElement('div');
    var finished = false, timer = null, player = null, sound = null, resize = null;
    unlockAudio();
    var audio = readAudio(url);
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;z-index:2147483000;pointer-events:none;overflow:hidden;contain:layout paint';
    stage.style.cssText = 'position:absolute;left:50%;top:50%;transform-origin:50% 50%;';
    box.appendChild(stage);
    (d.body || d.documentElement).appendChild(box);

    function end(why) {
      if (finished) return;
      if (typeof why === 'string') warn(why);
      finished = true;
      clearTimeout(timer);
      if (resize) { w.removeEventListener('resize', resize); if (w.visualViewport) w.visualViewport.removeEventListener('resize', resize); }
      try { if (player) { player.stopAnimation(); player.clear(); } } catch (e) {}
      try { if (sound) sound.stop(); } catch (e) {}
      try { box.remove(); } catch (e) {}
      done();
    }

    timer = setTimeout(function () { end('timed out while loading'); }, 25000);
    lib().then(function (SVGA) {
      var parser = new SVGA.Parser();
      parser.load(url, function (item) {
        if (finished) return;
        audio.then(function (buffer) {
          if (finished) return;
          try {
            var vw = Number(item && item.videoSize && item.videoSize.width);
            var vh = Number(item && item.videoSize && item.videoSize.height);
            if (!(vw > 0 && vh > 0)) throw new Error('animation has invalid dimensions');
            fitStage(stage, vw, vh);
            item.audios = []; // avoid double playback; Web Audio owns the sound track
            player = new SVGA.Player(stage);
            player.loops = 1;
            player.clearsAfterStop = true;
            player.onFinished(function () { end(); });
            player.setVideoItem(item);
            // Re-apply sizing after the player creates its canvas.
            fitStage(stage, vw, vh);
            resize = function () { fitStage(stage, vw, vh); };
            w.addEventListener('resize', resize, { passive: true });
            if (w.visualViewport) w.visualViewport.addEventListener('resize', resize, { passive: true });
            clearTimeout(timer);
            timer = setTimeout(function () { end(); }, 5500);
            player.startAnimation();
            fitStage(stage, vw, vh);
            if (buffer && audioCtx) {
              unlockAudio();
              sound = audioCtx.createBufferSource();
              sound.buffer = buffer;
              sound.connect(audioCtx.destination);
              sound.start(0);
            }
          } catch (e) { end('could not start (' + (e && e.message) + ')'); }
        });
      }, function () { end('file could not be loaded'); });
    }, function (e) { end('player library missing (' + (e && e.message) + ')'); });
  }

  function pump() {
    if (busy || !queue.length) return;
    if (d.hidden) { queue = []; return; }
    busy = true;
    runOne(queue.shift(), function () { busy = false; pump(); });
  }
  function play(url) {
    if (!validUrl(url)) { warn('invalid vehicle asset URL'); return false; }
    if (queue.length >= 3) queue.shift();
    queue.push(url);
    pump();
    return true;
  }
  w.VoxVehicle = {
    play: play,
    unlockAudio: unlockAudio,
    preload: function (url) {
      if (validUrl(url) && !parsed[url]) {
        parsed[url] = 1;
        try { fetch(url, { credentials: 'same-origin' }).catch(function () {}); } catch (e) {}
      }
    }
  };
})(window, document);
