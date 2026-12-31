// الجامعات: أول ٦٠ بطاقة في الصفحة، والباقي JSON يُحمَّل عند أول بحث أو «عرض الكل» (حزمة ٤)
(function () {
  var grid = document.getElementById('uni-grid');
  var input = document.getElementById('q');
  var more = document.getElementById('uni-more');
  var note = document.getElementById('uni-note');
  if (!grid) return;
  var all = null, loading = null;
  var norm = function (s) {
    return String(s || '').toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  };
  var card = function (u) {
    var a = document.createElement('a');
    a.className = 'uni-card'; var m=/^uni\/(.+)\.html$/.exec(u[0]||''); a.href = m ? 'uni/?b='+encodeURIComponent(m[1])+'&n='+encodeURIComponent(u[1]||'')+'&c='+(Number(u[2])||0) : u[0];
    var n = document.createElement('span'); n.className = 'uni-name';
    n.textContent = u[1];
    if (!/[\u0600-\u06FF]/.test(u[1]) && /[A-Za-z]{3}/.test(u[1])) n.lang = 'en';
    var c = document.createElement('span'); c.className = 'uni-count';
    c.textContent = Number(u[2]).toLocaleString('en-US');
    a.appendChild(n); a.appendChild(c);
    return a;
  };
  var render = function (list) {
    grid.textContent = '';
    var frag = document.createDocumentFragment();
    list.forEach(function (u) { frag.appendChild(card(u)); });
    grid.appendChild(frag);
    if (note) note.textContent = 'يُعرض ' + list.length.toLocaleString('en-US') +
      ' من ' + all.length.toLocaleString('en-US') + ' جامعة';
    if (more) more.hidden = list.length >= all.length;
  };
  var load = function () {
    if (all) return Promise.resolve(all);
    if (!loading) loading = fetch('data/universities.json?v=20261228b4')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { all = d; return d; });
    return loading;
  };
  var apply = function () {
    var q = norm(input && input.value).trim();
    load().then(function (d) {
      render(q ? d.filter(function (u) { return norm(u[1]).indexOf(q) !== -1; }) : d);
    }).catch(function () {
      if (note) note.textContent = 'تعذّر تحميل قائمة الجامعات كاملة — حدّث الصفحة.';
    });
  };
  if (input) {
    input.addEventListener('input', apply);
    var form = input.closest('form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); apply(); });
  }
  if (more) more.addEventListener('click', function () { if (input) input.value = ''; apply(); });
  var q0 = new URLSearchParams(location.search).get('q');
  if (q0 && input) { input.value = q0; apply(); }
})();
