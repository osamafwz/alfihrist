// «المزيد» في وضع التصفح: الصفحة بتتولد بـ٢٠ كارت بس، فالزرار بيجيب الدفعات
// من شاردات السجلات (data/rec/<n>.json) ٢٠ كل مرة لحد آخر المخزون.
(function () {
  var U = new URLSearchParams(location.search);
  if (U.get('q') || U.get('isced') || U.get('page')) return;
  var list = document.getElementById('res-list');
  var btn = document.getElementById('res-more');
  if (!list || !btn) return;
  var seen = new Set();
  Array.prototype.forEach.call(list.querySelectorAll('a[href*="thesis.html?id="]'), function (a) {
    var m = /id=([^&]+)/.exec(a.getAttribute('href') || '');
    if (m) seen.add(decodeURIComponent(m[1]));
  });
  var shard = -1, cache = null, keys = [], idx = 0, done = false, busy = false;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var nf = function (n) { return Number(n || 0).toLocaleString('en-US'); };

  function card(id, r) {
    return '<article class="card"><div class="ctop"><h4 class="ct"><a href="thesis.html?id=' + encodeURIComponent(id) + '" dir="auto">' + esc(r[0]) + '</a></h4>'
      + (r[11] ? '<div class="badges"><span class="b b-topic">' + esc(r[12] || r[11]) + '</span></div>' : '') + '</div>'
      + (r[2] ? '<div class="cmeta"><span class="a">' + esc(r[2]) + '</span></div>' : '')
      + '<div class="cf"><span class="cs">' + esc(r[5] || '') + (r[6] ? ' · ' + esc(r[6]) : '') + '</span></div></article>';
  }

  // الشاردات مخزّنة مضغوطة: نجيب .gz ونفكّه، ولو المتصفح مش بيدعم الفك نرجع للخام
  function getJSON(url) {
    var plain = function () {
      return fetch(url, { cache: 'force-cache' })
        .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    };
    if (typeof DecompressionStream === 'undefined') return plain();
    return fetch(url + '.gz', { cache: 'force-cache' })
      .then(function (r) {
        if (!r.ok || !r.body) return null;
        return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
      })
      .then(function (t) { return t ? JSON.parse(t) : plain(); })
      .catch(plain);
  }

  function nextShard() {
    return new Promise(function (res) {
      if (cache && idx < keys.length) return res(true);
      shard += 1;
      if (shard > 255) return res(false);
      getJSON('data/rec/' + shard + '.json')
        .then(function (o) { if (!o) return res(false); cache = o; keys = Object.keys(o); idx = 0; res(true); })
        .catch(function () { res(false); });
    });
  }

  function take(n) {
    var out = [];
    while (out.length < n) {
      if (!cache || idx >= keys.length) return out;
      var k = keys[idx++];
      if (seen.has(k)) continue;
      seen.add(k); out.push([k, cache[k]]);
    }
    return out;
  }

  function paint(rows) {
    if (!rows.length) return;
    list.insertAdjacentHTML('beforeend', rows.map(function (p) { return card(p[0], p[1]); }).join(''));
  }

  function finish() {
    done = true;
    btn.style.display = 'none';
    if (!document.getElementById('browse-end')) {
      var p = document.createElement('p');
      p.id = 'browse-end'; p.className = 'rescount';
      p.textContent = 'دي كل السجلات.';
      list.parentNode.insertBefore(p, list.nextSibling);
    }
  }

  btn.style.display = 'inline-block';
  btn.textContent = 'عرض المزيد';
  btn.onclick = function () {
    if (busy || done) return;
    busy = true; btn.disabled = true;
    nextShard().then(function (ok) {
      if (!ok) { finish(); return; }
      var rows = take(20);
      paint(rows);
      if (!rows.length) { finish(); return; }
      btn.disabled = false; busy = false;
      btn.textContent = 'عرض المزيد';
      var c = document.getElementById('res-count');
      if (c && !c.dataset.browsed) { c.dataset.browsed = '1'; }
    });
  };
})();
