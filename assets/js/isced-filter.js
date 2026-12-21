// فلتر ?isced=CODE لصفحة الرسائل: يعرض رسائل التصنيف من قوائم data/isced بدل الرسائل العشوائية.
import { loadJSON } from './gz.js';
const U = new URLSearchParams(location.search);
const code = U.get('isced') || '';
const list = document.getElementById('res-list');
if (/^\d{2,4}$/.test(code) && list && !U.get('q')) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = n => Number(n || 0).toLocaleString('en-US');
  const PAGE = 24;
  (async () => {
    let rows = [], name = '';
    try { rows = (await loadJSON('data/isced/' + code + '.json') || []).filter(r => r[0] === 't'); } catch (e) { rows = []; }
    try {
      const t = (await loadJSON('data/isced.json')).taxonomy;
      name = (t.broad && t.broad[code]) || (t.narrow && t.narrow[code]) || (t.detail && t.detail[code]) || '';
    } catch (e) {}
    const label = code + (name ? ' ' + name : '');
    const cnt = document.getElementById('res-count');
    const pg = document.getElementById('res-pager');
    if (pg) pg.innerHTML = '';
    const more = document.getElementById('res-more');
    const banner = '<div class="isced-filter-note">تصفية حسب التصنيف الأكاديمي: <b><bdi dir="rtl">' + esc(label) + '</bdi></b> <a href="theses.html">إزالة الفلتر</a> <a href="isced/' + code + '.html">صفحة التصنيف</a></div>';
    if (!rows.length) {
      list.innerHTML = '<li class="res-empty"><strong>لا توجد رسائل تحت هذا التصنيف.</strong><span>السبب هو الفلتر المختار: <bdi dir="rtl">' + esc(label) + '</bdi>.</span><span class="empty-actions"><a class="es-btn primary" href="theses.html">إزالة الفلتر وعرض كل الرسائل</a> <a class="es-btn" href="isced.html">العودة إلى التصنيف الأكاديمي</a></span></li>';
      if (cnt) cnt.innerHTML = banner;
      if (more) more.style.display = 'none';
      return;
    }
    let shown = 0;
    const draw = () => {
      const next = rows.slice(shown, shown + PAGE);
      list.insertAdjacentHTML('beforeend', next.map(r =>
        '<article class="card"><div class="ctop"><h4 class="ct"><a href="thesis.html?id=' + encodeURIComponent(r[1]) + '" dir="auto">' + esc(r[2]) + '</a></h4>'
        + '<div class="badges"><span class="b b-topic">' + esc(label) + '</span></div></div>'
        + (r[3] ? '<div class="cmeta"><span>' + esc(r[3]) + '</span></div>' : '') + '</article>').join(''));
      shown += next.length;
      if (cnt) cnt.innerHTML = banner + '<b>' + nf(rows.length) + '</b> رسالة — المعروض ' + nf(shown);
      if (more) { more.style.display = shown < rows.length ? 'inline-block' : 'none'; more.textContent = 'عرض المزيد (باقي ' + nf(rows.length - shown) + ')'; more.onclick = draw; }
    };
    list.innerHTML = '';
    draw();
  })();
}
