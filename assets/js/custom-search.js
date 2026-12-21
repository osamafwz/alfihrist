// «البحث المخصص»: سطر صغير جدًا داخل الأقسام. لوحة الفلاتر مخفية ولا تظهر إلا بالضغط عليه.
(function () {
  var page = location.pathname.split('/').pop();
  if (!/^(books|articles|theses|patents)\.html$/.test(page) || document.body.classList.contains('home')) return;
  var f = document.getElementById('filters');
  var q = document.getElementById('q');
  if (!f || !q) return;
  var form = q.closest('form') || q.parentElement;
  var U = new URLSearchParams(location.search);
  var active = ['isced', 'journal', 'year', 'provider', 'lang', 'topic', 'deg', 'uni'].some(function (k) { return U.get(k); });
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cs-link';
  btn.textContent = 'البحث المخصص';
  btn.setAttribute('aria-expanded', active ? 'true' : 'false');
  btn.setAttribute('aria-controls', 'filters');
  document.body.classList.toggle('cs-closed', !active);
  btn.addEventListener('click', function () {
    var open = document.body.classList.toggle('cs-closed') === false;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  var wrap = document.createElement('div');
  wrap.className = 'cs-line';
  wrap.appendChild(btn);
  form.insertAdjacentElement('afterend', wrap);
})();
