(function (w) {
  'use strict';
  // Profile background picture: change it next to the avatar (edit profile) and show it on the own and other users' profile headers.
  var OK = /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/;
  var own = { url: undefined, at: 0 }, others = {};
  function $(id) { return document.getElementById(id); }
  function shown(el) { return !!el && w.getComputedStyle(el).display !== 'none'; }
  function api(p, o) { return w.VoxApi.api(p, o); }
  function live() { return w.VoxApi && w.VoxApi.hasSession && w.VoxApi.hasSession(); }

  function paint(el, url) {
    if (!el) return;
    if (url && OK.test(url)) {
      if (el.dataset.vxbg === url) return;
      el.dataset.vxbg = url;
      el.style.backgroundImage = 'linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.45)),url("' + url + '")';
      el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center';
    } else if (el.dataset.vxbg) {
      delete el.dataset.vxbg; el.style.backgroundImage = ''; el.style.backgroundSize = ''; el.style.backgroundPosition = '';
    }
  }
  function head(inner) { var el = inner && (inner.closest('.ph') || inner.parentElement); return el; }

  function loadOwn(force) {
    if (!live() || (!force && own.url !== undefined && Date.now() - own.at < 30000)) return Promise.resolve();
    own.at = Date.now();
    return api('/api/users/me').then(function (r) { own.url = (r.profile && r.profile.backgroundUrl) || null; }, function () { /* keep previous */ });
  }
  function otherId() { var id = $('vu-id'); if (!shown($('v-user')) || !id) return null; var m = /(\d{8})/.exec(id.textContent); return m ? m[1] : null; }

  function tick() {
    if (!w.VoxApi) return;
    var pf = $('pfav');
    if (pf && shown($('v-prof'))) { loadOwn(false).then(function () { paint(head(pf), own.url); }); }
    var oid = otherId();
    if (oid && live()) {
      var c = others[oid], h = head($('vu-av'));
      if (c && c.url !== undefined) paint(h, c.url); else paint(h, null);
      if (!c || Date.now() - c.at > 60000) {
        others[oid] = { url: c ? c.url : undefined, at: Date.now() };
        api('/api/users/' + oid).then(function (r) { others[oid] = { url: (r.profile && r.profile.backgroundUrl) || null, at: Date.now() }; if (otherId() === oid) paint(head($('vu-av')), others[oid].url); }, function () { /* ignore */ });
      }
    }
    mountEditor();
  }

  function downscale(file) {
    return new Promise(function (resolve) {
      if (!w.createImageBitmap || !file.type || file.type.indexOf('image/') !== 0 || file.type === 'image/gif') return resolve(file);
      w.createImageBitmap(file).then(function (bmp) {
        var k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', 0.85);
      }, function () { resolve(file); });
    });
  }
  function toast(t) { try { w.toast ? w.toast(t) : alert(t); } catch (e) { /* ignore */ } }

  function setBackground(file) {
    return w.VoxCrop(file, 1080, 1240).then(function (cut) {
      if (!cut) return false;
      return downscale(cut).then(function (blob) { return api('/api/users/me/background', { method: 'PUT', blob: blob }); }).then(function (r) {
        own = { url: r.backgroundUrl || null, at: Date.now() }; toast('Profile background updated'); return true;
      });
    });
  }
  function pickBackground() {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () { var f = inp.files && inp.files[0]; if (f) setBackground(f).catch(function (e) { toast((e && e.message) || 'Upload failed'); }); };
    inp.click();
  }
  w.VoxMedia = Object.assign(w.VoxMedia || {}, { pickBackground: pickBackground });

  function mountEditor() {
    var av = $('mdav'); if (!av || $('mdbgRow')) return;
    var box = av.closest('.mpw'); if (!box || !box.parentNode) return;
    var row = document.createElement('div');
    row.id = 'mdbgRow'; row.className = 'fl';
    row.innerHTML = '<label>Profile background</label><div class="iv"><span id="mdbgTxt" style="cursor:pointer;flex:1">Tap to change background picture</span><span id="mdbgDel" style="cursor:pointer;color:#e53935;margin-left:12px">Remove</span></div><input id="mdbgFile" type="file" accept="image/*" style="display:none">';
    box.parentNode.insertBefore(row, box.nextSibling);
    var inp = $('mdbgFile');
    $('mdbgTxt').onclick = function () { inp.value = ''; inp.click(); };
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      $('mdbgTxt').textContent = 'Uploading…';
      setBackground(f).then(function (ok) {
        $('mdbgTxt').textContent = ok ? 'Background updated' : 'Tap to change background picture';
      }).catch(function (e) { $('mdbgTxt').textContent = 'Tap to change background picture'; toast((e && e.message) || 'Upload failed'); });
    };
    $('mdbgDel').onclick = function () {
      api('/api/users/me/background', { method: 'DELETE' }).then(function () { own = { url: null, at: Date.now() }; $('mdbgTxt').textContent = 'Tap to change background picture'; toast('Background removed'); }, function (e) { toast((e && e.message) || 'Failed'); });
    };
  }

  setInterval(tick, 1200);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { own.at = 0; } });
})(window);
/* Photo cropper: drag to move, pinch or slider to zoom. VoxCrop(file, width, height) -> Promise<Blob|File|null>. GIFs pass through. */
(function (w) {
  'use strict';
  w.VoxCrop = function (file, W, H) {
    if (!file || file.type === 'image/gif') return Promise.resolve(file || null);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.onload = function () {
        var vw = Math.min(w.innerWidth - 32, (w.innerHeight - 190) * W / H), vh = vw * H / W;
        var box = document.createElement('div');
        box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font:16px sans-serif;color:#fff';
        var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        cv.style.cssText = 'width:' + vw + 'px;height:' + vh + 'px;touch-action:none;outline:2px solid #2ec4a6';
        var zoom = document.createElement('input'); zoom.type = 'range'; zoom.min = 1; zoom.max = 5; zoom.step = 0.01; zoom.value = 1; zoom.style.width = '80%';
        var bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:20px';
        function btn(t, bg, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.style.cssText = 'border:0;border-radius:24px;padding:12px 32px;font-size:16px;color:#fff;background:' + bg; b.onclick = fn; bar.appendChild(b); }
        var ctx = cv.getContext('2d'), min = Math.max(W / img.naturalWidth, H / img.naturalHeight), z = 1, x = 0, y = 0, pts = {};
        function draw() {
          var iw = img.naturalWidth * min * z, ih = img.naturalHeight * min * z;
          var mx = (iw - W) / 2, my = (ih - H) / 2; x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, (W - iw) / 2 + x, (H - ih) / 2 + y, iw, ih);
        }
        function setZoom(v) { z = Math.max(1, Math.min(5, v)); zoom.value = z; draw(); }
        zoom.oninput = function () { setZoom(Number(zoom.value)); };
        cv.onpointerdown = function (e) { cv.setPointerCapture(e.pointerId); pts[e.pointerId] = [e.clientX, e.clientY]; };
        cv.onpointerup = cv.onpointercancel = function (e) { delete pts[e.pointerId]; };
        cv.onpointermove = function (e) {
          var p = pts[e.pointerId]; if (!p) return;
          var ids = Object.keys(pts), o = ids.length > 1 ? pts[ids[0] == e.pointerId ? ids[1] : ids[0]] : null;
          if (o) { var a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (a) setZoom(z * b / a); }
          else { x += (e.clientX - p[0]) * W / vw; y += (e.clientY - p[1]) * H / vh; draw(); }
          pts[e.pointerId] = [e.clientX, e.clientY];
        };
        function close(v) { box.remove(); URL.revokeObjectURL(url); resolve(v); }
        btn('Cancel', '#555', function () { close(null); });
        btn('Save', '#2ec4a6', function () { cv.toBlob(function (b) { close(b || file); }, 'image/jpeg', 0.9); });
        box.appendChild(cv); box.appendChild(zoom); box.appendChild(bar); document.body.appendChild(box); draw();
      };
      img.src = url;
    });
  };
})(window);
