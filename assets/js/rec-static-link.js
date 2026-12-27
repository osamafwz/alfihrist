/* روابط «النسخة الثابتة» (rec/<id>.html):
   1) في صفحة السجل التفاعلية: بانر رابط للنسخة الثابتة.
   2) في صفحات الأقسام والقوائم: رابط صغير جنب كل سجل ليه نسخة ثابتة — يخلي جوجل يوصلها بالزحف. */
(function () {
  var IDS = null, FILES = {}, loading = false, cbs = [];
  function withIds(fn) {
    if (IDS) return fn(IDS);
    cbs.push(fn);
    if (loading) return;
    loading = true;
    fetch('data/rec-static.json', { cache: 'force-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { IDS = (d && d.ids) ? d.ids : []; FILES = (d && d.files) ? d.files : {}; })
      .catch(function () { IDS = []; })
      .then(function () { var l = cbs; cbs = []; l.forEach(function (f) { try { f(IDS); } catch (e) {} }); });
  }
  var REC = /(?:book|thesis|article|patent)\.html\?id=([^&#]+)/;

  /* ── 1) صفحة السجل ─────────────────────────────────────────── */
  var q = new URLSearchParams(location.search);
  var rid = q.get('id');
  if (rid) {
    withIds(function (ids) {
      if (ids.indexOf(rid) === -1) return;
      var url = 'rec/' + (FILES[rid] || (encodeURIComponent(rid) + '.html'));
      function show() {
        if (document.querySelector('.rec-static-note')) return;
        var box = document.createElement('p');
        box.className = 'rec-static-note';
        box.style.cssText = 'margin:14px 0;padding:10px 14px;border:1px solid #e2d9c6;border-radius:10px;background:#fbf8f1;font-size:14px';
        box.innerHTML = 'هذه الصفحة لها نسخة ثابتة سريعة بدون جافاسكربت: <a href="' + url + '" style="font-weight:700">افتح النسخة الثابتة</a>';
        var sels = ['#rec', '.rec-head', '#card', '.card', '.rec', '#record', 'main h1', 'h1', 'main'];
        for (var i = 0; i < sels.length; i++) {
          var el = document.querySelector(sels[i]);
          if (el && el.parentNode) { el.parentNode.insertBefore(box, el); return; }
        }
        document.body.insertBefore(box, document.body.firstChild);
      }
      show();
      setTimeout(show, 1500);
      setTimeout(show, 4000);
    });
    return;
  }

  /* ── 2) صفحات الأقسام والقوائم ─────────────────────────────── */
  function decorate() {
    var links = document.querySelectorAll('a[href*=".html?id="]:not([data-recstatic])');
    if (!links.length) return;
    withIds(function (ids) {
      var set = null;
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        a.setAttribute('data-recstatic', '1');
        var m = REC.exec(a.getAttribute('href') || '');
        if (!m) continue;
        var id = decodeURIComponent(m[1]);
        if (ids.indexOf(id) === -1) continue;
        if (a.nextElementSibling && a.nextElementSibling.className === 'rec-static-mini') continue;
        var mini = document.createElement('a');
        mini.className = 'rec-static-mini';
        mini.href = 'rec/' + (FILES[id] || (encodeURIComponent(id) + '.html'));
        mini.textContent = 'نسخة ثابتة';
        mini.style.cssText = 'margin-inline-start:6px;font-size:11px;padding:1px 6px;border:1px solid #e2d9c6;border-radius:8px;color:#8a6d2f;text-decoration:none;white-space:nowrap';
        a.parentNode.insertBefore(mini, a.nextSibling);
      }
    });
  }
  var t = null;
  function queue() { if (t) return; t = setTimeout(function () { t = null; decorate(); }, 600); }
  decorate();
  setTimeout(decorate, 1200);
  setTimeout(decorate, 3000);
  if (document.body) new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
})();
