// كارت السجل الموحّد لكل العائلات (رسالة · كتاب · مقالة · براءة) — مكوّن واحد مشترك.
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function badges(el, items) {
    if (!el) return;
    el.innerHTML = (items || []).filter(function (x) { return x && x.v; })
      .map(function (x) { return '<span class="b b-' + x.t + '">' + esc(x.v) + '</span>'; }).join('');
  }
  window.FHREC = { badges: badges, esc: esc };
})();
