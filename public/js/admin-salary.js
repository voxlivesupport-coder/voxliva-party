/* Admin panel: Weekly Salary Management */
(function () {
  'use strict';
  var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var n = function (v) { return Number(v || 0).toLocaleString('en-US'); };
  function request(url, body, code) {
    var h = { Authorization: 'Bearer ' + sessionStorage.getItem('vox_admin_token'), 'Content-Type': 'application/json' };
    if (code) h['X-Step-Up-Code'] = code;
    return fetch(url, { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) { var x = new Error(j.message || j.error || 'Request failed'); x.code = j.error; throw x; } return j; });
    });
  }
  function ask(text) { var c = (prompt(text) || '').trim(); if (!c) throw new Error('Cancelled: no authenticator code entered'); return c; }
  // Releasing money can require a two-factor code (REQUIRE_ADMIN_TOTP): ask for it, enrolling first if needed.
  function call(path, body) {
    var url = '/api/admin/salary' + path;
    return request(url, body).catch(function (err) {
      if (err.code === 'step_up_required') return request(url, body, ask('Enter the 6-digit Authenticator code'));
      if (err.code !== 'totp_enrollment_required') throw err;
      return request('/api/admin/totp/begin', {}).then(function (t) {
        var code = ask('Add this key in Google Authenticator, then enter the 6-digit code:\n\n' + t.secret);
        return request('/api/admin/totp/confirm', { code: code }).then(function () { throw new Error('Authenticator is set up. Wait for the next code, then press Release again.'); });
      });
    });
  }
  function table(rows) {
    return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;white-space:nowrap" cellpadding="6"><tr><th>Week</th><th>Host ID</th><th>Name</th><th>Gifts</th><th>Tier</th><th>Salary</th><th>Status</th><th>Transaction</th></tr>' +
      rows.map(function (r) { return '<tr style="border-top:1px solid #2b2270">' + [r.periodId, r.publicId, r.name, n(r.total), r.tier + (r.total >= 1e9 ? ' (1B+ review)' : ''), n(r.salary), r.status + (r.error ? ': ' + r.error : ''), r.txnId].map(function (v) { return '<td>' + e(v) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</table></div>' + (rows.length ? '' : '<p>No records.</p>');
  }
  var oops = function (err) { alert(err.message); };
  window.VoxSalaryAdmin = function (el, ctx) {
    return call('/periods').then(function (d) {
      var opts = d.periods.map(function (p) { return '<option value="' + p.id + '">#' + p.id + ' · ' + e(p.label) + ' · ' + p.status + '</option>'; }).join('');
      if (ctx.index === 2) {
        var s = d.settings;
        el.innerHTML = '<p>Closing day (0 = Sunday, 1 = Monday)<input id="sd" type="number" value="' + s.closeDow + '"></p><p>Closing time, minutes after midnight<input id="sm" type="number" value="' + s.closeMinute + '"></p><p>Timezone, minutes from UTC (India 330, Bangladesh 360)<input id="sz" type="number" value="' + s.tzOffset + '"></p><p>Changes apply from the next week.</p><button class="btn" id="ss">Save</button><h3>Official tiers</h3>' +
          d.tiers.map(function (t) { return '<div>' + t.tier + '. ' + n(t.target) + ' → ' + (t.salary ? n(t.salary) : 'Earn More (not confirmed)') + '</div>'; }).join('');
        el.querySelector('#ss').onclick = function () { call('/settings', { closeDow: el.querySelector('#sd').value, closeMinute: el.querySelector('#sm').value, tzOffset: el.querySelector('#sz').value }).then(function () { alert('Saved'); }, oops); };
        return;
      }
      if (ctx.index === 1) {
        el.innerHTML = '<input id="sq" placeholder="Host ID or name"><select id="sw"><option value="">All weeks</option>' + opts + '</select><input id="st" type="number" placeholder="Tier"><button class="btn" id="sf">Search</button><div id="so"></div>';
        var find = function () { call('/payouts?q=' + encodeURIComponent(el.querySelector('#sq').value) + '&period=' + el.querySelector('#sw').value + '&tier=' + el.querySelector('#st').value).then(function (r) { el.querySelector('#so').innerHTML = table(r.payouts); }, oops); };
        el.querySelector('#sf').onclick = find; find(); return;
      }
      el.innerHTML = '<select id="sw">' + opts + '</select><p><button class="btn" id="bc">Calculate Weekly Salary</button> <button class="btn" id="bp">Preview</button> <button class="btn" id="br">Release All Salaries</button> <button class="btn" id="bd">Download PDF</button></p><div id="so"></div>';
      var sel = el.querySelector('#sw'), out = el.querySelector('#so'), buttons = [].slice.call(el.querySelectorAll('button'));
      var done = d.periods.filter(function (p) { return p.status !== 'open' && p.status !== 'released'; })[0]; if (done) sel.value = done.id;
      var show = function (r) {
        var m = r.summary;
        out.innerHTML = '<p><b>Salary week:</b> ' + e(r.period.label) + ' (' + r.period.status + (r.period.ended ? '' : ', still running') + ')</p>' +
          [['Registered hosts', m.registeredHosts], ['Eligible hosts', m.eligibleHosts], ['Targets achieved', m.targetsAchieved], ['Total salary (diamonds)', m.totalSalary], ['Distributed', m.paidDiamonds], ['Pending salary', m.pendingDiamonds], ['Paid hosts', m.paidHosts], ['Failed', m.failed]].map(function (x) { return '<div>' + x[0] + ': <b>' + n(x[1]) + '</b></div>'; }).join('') + table(r.payouts);
      };
      var run = function (p) { buttons.forEach(function (b) { b.disabled = true; }); p.then(show, oops).then(function () { buttons.forEach(function (b) { b.disabled = false; }); }); };
      el.querySelector('#bp').onclick = sel.onchange = function () { run(call('/periods/' + sel.value)); };
      el.querySelector('#bc').onclick = function () { run(call('/periods/' + sel.value + '/calculate', {})); };
      el.querySelector('#br').onclick = function () { if (confirm('Release salaries of week #' + sel.value + ' to all eligible hosts?')) var st = d.periods.filter(function (p) { return String(p.id) === sel.value; })[0].status; run(st === 'open' ? call('/periods/' + sel.value + '/calculate', {}).then(function () { return call('/periods/' + sel.value + '/release', {}); }) : call('/periods/' + sel.value + '/release', {})); };
      el.querySelector('#bd').onclick = function () {
        fetch('/api/admin/salary/periods/' + sel.value + '/report.pdf', { headers: { Authorization: 'Bearer ' + sessionStorage.getItem('vox_admin_token') } })
          .then(function (r) { if (!r.ok) throw new Error('No report yet: release the salaries first'); return r.blob(); })
          .then(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'voxliva-salary-week-' + sel.value + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); }, oops);
      };
      run(call('/periods/' + sel.value));
    });
  };
})();
