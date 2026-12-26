/* VoxLiva Me-page navigation: connect each menu row to an implemented screen. */
(function (w, d) {
  'use strict';
  function toast(message) {
    var el = d.getElementById('toast');
    if (!el) { w.alert(message); return; }
    el.textContent = message; el.style.display = 'block'; el.classList.add('show');
    w.clearTimeout(el.__voxTimer);
    el.__voxTimer = w.setTimeout(function () { el.classList.remove('show'); el.style.display = 'none'; }, 2200);
  }
  function go(view, target) {
    if (typeof w.show === 'function') w.show(view);
    if (target) w.setTimeout(function () {
      var el = typeof target === 'string' ? d.querySelector(target) : target;
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }
  function label(row) { var b = row && row.querySelector('b'); return b ? b.textContent.trim().toLowerCase() : ''; }
  function bind() {
    d.querySelectorAll('#v-me .menu .mi').forEach(function (row) {
      if (row.dataset.voxMenuBound) return;
      row.dataset.voxMenuBound = '1';
      var name = label(row);
      if (name === 'svip') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); go('svip'); }, true);
      else if (name === 'gold mine') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); toast('Gold Mine is not available yet.'); }, true);
      else if (name === 'medal') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); go('medal'); }, true);
      else if (name === 'level') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); go('lvl'); }, true);
      else if (name === 'cp/friend') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); if (w.VoxCP) w.VoxCP.open(); else go('cp'); }, true);
      else if (name === 'family') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); go('prof', '#v-prof .pbody h3'); }, true);
      else if (name === 'store') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); if (w.VoxStore) w.VoxStore.open('frames'); else toast('Store is loading. Please try again.'); }, true);
      else if (name === 'my items') row.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); go('prof', '#piFrm'); }, true);
    });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', bind); else bind();
  w.addEventListener('load', bind);
})(window, document);
