
// ===== Full-page Room Settings (replaces the old bottom sheet). Design units: the 1080px room stage. =====
settingsSheet = function (focus) {
  if (document.getElementById('rsPage')) return;
  var live = !!(window.__rt && __rt.ready), owner = !live || __rt.role === 'owner';
  if (live && !__rt.canMod()) { toast('Only the owner or admins can open room settings'); return; }
  var V = live ? parent.VoxRoom : null, host = $('#sheet').parentNode;
  var page = document.createElement('div'); page.id = 'rsPage';
  page.style.cssText = 'position:absolute;inset:0;z-index:80;background:#f2f4f4;color:#1b1b26;display:flex;flex-direction:column;font-size:44px';
  host.appendChild(page);
  var subBox = null;
  function close() { page.remove(); }
  function head(title, back) {
    var h = document.createElement('div');
    h.style.cssText = 'flex:none;position:relative;background:#fff;height:240px;text-align:center;font-size:56px;line-height:100px;padding-top:110px;box-sizing:border-box';
    h.innerHTML = '<button type="button" aria-label="Back" style="position:absolute;left:20px;top:100px;width:130px;height:120px;border:0;background:none;font-size:90px;color:#333">‹</button>' + esc(title);
    h.querySelector('button').onclick = back; return h;
  }
  function row(id, label, value, extra) {
    return '<button type="button" data-row="' + id + '" style="display:flex;align-items:center;width:100%;min-height:158px;padding:0 48px;border:0;border-bottom:2px solid #e6e8e8;background:#fff;font:inherit;color:inherit;text-align:left' + (extra || '') + '"><span style="flex:none">' + label + '</span><span style="flex:1;min-width:0;text-align:right;color:#9b9ba3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:40px">' + (value || '') + '</span><span style="color:#cfcfd4;font-size:70px;padding-left:36px">›</span></button>';
  }
  function who(v) { return v === 'admins' ? 'Owner & admins' : 'Anyone'; }
  function pic(src, size) { return src ? '<img alt="" src="' + esc(src) + '" style="width:' + size + 'px;height:' + size + 'px;object-fit:cover;border-radius:20px;vertical-align:middle">' : '<span style="font-size:70px">🖼</span>'; }
  function paint() {
    page.innerHTML = '';
    page.appendChild(head('Settings', close));
    var body = document.createElement('div'); body.style.cssText = 'flex:1;overflow-y:auto;padding-bottom:80px';
    var gap = '<div style="height:32px"></div>';
    body.innerHTML = row('photo', 'Profile', pic(S.roomPhoto, 170), ';min-height:210px') + row('name', 'Room Name', esc(S.roomName)) + row('ann', 'Announcement', esc(S.announce)) + gap +
      row('chat', 'Who Can Send Room Chat', who(S.chatWho)) + row('mic', 'Who Can Take The Mic', who(S.micWho)) + row('pin', 'Room Password', S.roomLocked ? 'On' : 'Off') +
      row('theme', 'Room Theme', THEMES[S.theme] ? THEMES[S.theme].n : (S.theme ? 'My picture' : '')) + (live ? row('admins', 'Admins', '') + gap + row('blocked', 'Blocked List', '') + row('kicks', 'Kick History', '') : '');
    page.appendChild(body);
    body.querySelectorAll('[data-row]').forEach(function (b) { b.onclick = function () { open[b.dataset.row](); }; });
  }
  // A second page on top of the list, for one setting.
  function sub(title, html, after) {
    if (subBox) subBox.remove();
    subBox = document.createElement('div');
    subBox.style.cssText = 'position:absolute;inset:0;background:#f2f4f4;display:flex;flex-direction:column;z-index:1';
    subBox.appendChild(head(title, back));
    var body = document.createElement('div'); body.style.cssText = 'flex:1;overflow-y:auto;padding:40px 48px'; body.innerHTML = html;
    subBox.appendChild(body); page.appendChild(subBox); if (after) after(body);
  }
  function back() { if (subBox) { subBox.remove(); subBox = null; } paint(); }
  var BTN = 'display:block;width:100%;min-height:130px;margin-top:40px;border:0;border-radius:65px;background:#12b38f;color:#fff;font:inherit;font-weight:700';
  var INP = 'display:block;width:100%;box-sizing:border-box;padding:36px;border:2px solid #dcdfe0;border-radius:24px;background:#fff;color:#1b1b26;font:inherit';
  function commit(patch, local) {
    var done = function () { Object.keys(local).forEach(function (k) { S[k] = local[k]; }); renderAll(); applyTheme(); back(); toast('Saved'); };
    if (live) V.updateRoom(patch).then(done, rtFail); else done();
  }
  function textEdit(title, key, field, max, multi) {
    sub(title, (multi ? '<textarea id="rsIn" rows="5" maxlength="' + max + '" style="' + INP + '"></textarea>' : '<input id="rsIn" maxlength="' + max + '" style="' + INP + '">') + '<button type="button" id="rsOk" style="' + BTN + '">Save</button>', function () {
      var i = document.getElementById('rsIn'); i.value = S[key] || '';
      document.getElementById('rsOk').onclick = function () {
        var v = i.value.trim(); if (!v && !multi) { toast('Enter a room name'); return; }
        var p = {}, l = {}; p[field] = v; l[key] = v; commit(p, l);
      };
    });
  }
  function choose(title, key) {
    if (!owner) { toast('Only the room owner can change this'); return; }
    sub(title, row('anyone', 'Anyone', S[key] === 'admins' ? '' : '✓') + row('admins', 'Owner & admins', S[key] === 'admins' ? '✓' : ''), function (b) {
      b.querySelectorAll('[data-row]').forEach(function (x) { x.onclick = function () { var p = {}, l = {}; p[key] = l[key] = x.dataset.row; commit(p, l); }; });
    });
  }
  function upload(kind, after) {
    pickImage(function (data) {
      if (!live) { after(data); return; }
      toast('Uploading…');
      parent.VoxApi.uploadRoomPhoto(String(parent.VOX_ROOM_ID), data, kind).then(after, rtFail);
    }, kind === 'wallpaper' ? 1600 : 512);
  }
  function people(title, key, empty, action) {
    sub(title, (key === 'admins' && owner ? '<input id="rsUid" inputmode="numeric" placeholder="User ID" style="' + INP + '"><button type="button" id="rsAdd" style="' + BTN + ';margin:24px 0 40px">Add admin</button>' : '') + '<div id="rsList">Loading…</div>', function () {
      function load() {
        V.emit('room:lists').then(function (r) {
          var box = document.getElementById('rsList'); if (!box) return;
          var list = r.lists[key];
          box.innerHTML = list.length ? list.map(function (u) {
            var note = u.at ? new Date(u.at).toLocaleString() + (u.by ? ' · by ' + u.by : '') : 'ID ' + u.id;
            return '<div style="display:flex;align-items:center;gap:28px;background:#fff;padding:28px;border-bottom:2px solid #e6e8e8">' + pic(u.photoUrl && u.photoUrl.indexOf('/uploads/') === 0 ? u.photoUrl : '', 110) + '<div style="flex:1;min-width:0">' + esc(u.displayName) + '<div style="font-size:32px;color:#9b9ba3">' + esc(note) + '</div></div>' + (action && (key !== 'admins' || owner) ? '<button type="button" data-id="' + esc(u.id) + '" style="border:0;border-radius:40px;padding:22px 34px;font-size:36px;background:#e9eeee">' + action.label + '</button>' : '') + '</div>';
          }).join('') : '<div style="text-align:center;color:#9b9ba3;padding:80px 0">' + empty + '</div>';
          box.querySelectorAll('[data-id]').forEach(function (b) { b.onclick = function () { action.run(b.dataset.id).then(load, rtFail); }; });
        }, rtFail);
      }
      var add = document.getElementById('rsAdd');
      if (add) add.onclick = function () { var id = document.getElementById('rsUid').value.trim(); if (!id) { toast('Enter a user ID'); return; } V.setAdmin(id, true).then(function () { toast('Admin added'); load(); }, rtFail); };
      load();
    });
  }
  var open = {
    photo: function () { upload('', function (url) { if (url) S.roomPhoto = url; renderAll(); paint(); toast('Room picture updated'); }); },
    name: function () { textEdit('Room Name', 'roomName', 'name', 30); },
    ann: function () { textEdit('Announcement', 'announce', 'announcement', 200, true); },
    chat: function () { choose('Who Can Send Room Chat', 'chatWho'); },
    mic: function () { choose('Who Can Take The Mic', 'micWho'); },
    pin: function () {
      if (!owner) { toast('Only the room owner can change the password'); return; }
      if (!live) { toast('Connect to the server first'); return; }
      sub('Room Password', '<input id="rsPin" inputmode="numeric" maxlength="4" placeholder="4-digit password" style="' + INP + '"><button type="button" id="rsOk" style="' + BTN + '">' + (S.roomLocked ? 'Change password' : 'Turn on password') + '</button>' + (S.roomLocked ? '<button type="button" id="rsOff" style="' + BTN + ';background:#c9ced0">Turn off password</button>' : ''), function () {
        function set(on, pin) { V.setRoomLock(on, pin).then(function () { S.roomLocked = on; back(); toast(on ? 'Password saved' : 'Password off'); }, rtFail); }
        document.getElementById('rsOk').onclick = function () { var p = document.getElementById('rsPin').value.trim(); if (!/^\d{4}$/.test(p)) { toast('Enter exactly 4 digits'); return; } set(true, p); };
        var off = document.getElementById('rsOff'); if (off) off.onclick = function () { set(false, ''); };
      });
    },
    theme: function () {
      var cards = Object.keys(THEMES).map(function (k) { return '<button type="button" data-th="' + k + '" style="height:300px;border-radius:28px;border:8px solid ' + (S.theme === k ? '#12b38f' : 'transparent') + ';background:' + (THEMES[k].bg || 'linear-gradient(#2b2866,#7a5ac0)') + ';color:#fff;font:inherit;font-size:36px;text-shadow:0 2px 8px #000">' + esc(THEMES[k].n) + '</button>'; }).join('');
      sub('Room Theme', '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px">' + cards + '</div><button type="button" id="rsUp" style="' + BTN + '">Upload my picture (SVIP)</button>', function (b) {
        b.querySelectorAll('[data-th]').forEach(function (c) { c.onclick = function () { commit({ theme: c.dataset.th }, { theme: c.dataset.th }); }; });
        document.getElementById('rsUp').onclick = function () { upload('wallpaper', function (url) { S.theme = url; applyTheme(); back(); toast('Background changed'); }); };
      });
    },
    admins: function () { people('Admins', 'admins', 'No admins yet', { label: 'Remove', run: function (id) { return V.setAdmin(id, false); } }); },
    blocked: function () { people('Blocked List', 'blocked', 'Nobody is blocked', { label: 'Unblock', run: function (id) { return V.unblockUser(id); } }); },
    kicks: function () { people('Kick History', 'kicks', 'No one has been kicked'); }
  };
  paint();
  if (focus === 'ann') open.ann();
};
