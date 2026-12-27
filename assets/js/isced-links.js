// أرقام جدول التخصصات تصبح روابط لصفحة النتائج المفلترة على نفس التصنيف.
// لا تغيير في المولّد: بيشتغل على الجدول كما هو في الصفحة.
(function () {
  var rows = document.querySelectorAll('tr.isced-broad, tr.isced-child');
  if (!rows.length) return;
  // [index في الصف] → صفحة القسم اللي بتقرا ?isced=
  // الكتب والمقالات: فلتر ?isced= اتصلّح واتأكد حيًّا — الأرقام التلاتة بقت روابط.
  var TARGETS = { 1: 'theses.html', 2: 'books.html', 3: 'articles.html' };
  // الأساس المطلق للموقع من رابط manifest (موجود في كل صفحة): …/alfihrist/
  // ملاحظة: canonical بتاع صفحات isced/*.html بيخلص بـ/isced/ فما ينفعش أساس.
  var manEl = document.querySelector('link[rel=manifest]');
  var BASE_URL = manEl ? manEl.href.replace(/manifest\.json.*$/, '')
    : (location.pathname.indexOf('/isced/') !== -1 ? '../' : '');
  var style = document.createElement('style');
  style.textContent = '.isced-num-link{color:inherit;text-decoration:none;border-bottom:1px dotted currentColor;padding-bottom:1px}'
    + '.isced-num-link:hover{color:#1B5E49;border-bottom-style:solid}';
  document.head.appendChild(style);
  rows.forEach(function (tr) {
    var codeEl = tr.querySelector('code');
    if (!codeEl) return;
    var code = (codeEl.textContent || '').trim();
    if (!/^\d{2,4}$/.test(code)) return;
    var cells = tr.querySelectorAll('td');
    Object.keys(TARGETS).forEach(function (idx) {
      var td = cells[Number(idx)];
      if (!td) return;
      if (td.querySelector('a')) return; // الرابط موجود أصلًا من المولّد — ما نلمسوش
      var raw = (td.textContent || '').trim();
      var n = Number(raw.replace(/[^\d]/g, ''));
      if (!n) return; // صفر = مش رابط
      var a = document.createElement('a');
      a.className = 'isced-num-link';
      // الأساس من canonical (رابط مطلق لصفحة الموقع) — يشتغل صح من الجذر ومن مجلد isced/
      a.href = BASE_URL + TARGETS[idx] + '?isced=' + encodeURIComponent(code);
      a.title = 'اعرض النتائج المفلترة على التصنيف ' + code;
      a.textContent = raw;
      td.textContent = '';
      td.appendChild(a);
    });
  });
})();
