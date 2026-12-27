// فلتر ?isced=CODE لصفحات الرسائل/الكتب/المقالات: يعرض سجلات التصنيف من data/isced.
// كل نوع ليه حالته الفاضية الواضحة (٠ سجل + سبب + روابط)، مفيش شاشة بيضا.
import { loadJSON } from './gz.js';

const U = new URLSearchParams(location.search);
const code = U.get('isced') || '';
const path = location.pathname;
const KIND = path.includes('books') ? 'b' : path.includes('articles') ? 'a' : 't';
const WORD = { t: ['رسالة', 'رسائل'], b: ['كتاب', 'كتب'], a: ['مقالة', 'مقالات'] }[KIND];
const LIST_PAGE = { t: 'theses.html', b: 'books.html', a: 'articles.html' }[KIND];
const REC = { t: 'thesis.html?id=', b: 'book.html?id=', a: 'article.html?doi=' }[KIND];

const list = document.getElementById('res-list') || document.getElementById('list');
const cntEl = document.getElementById('res-count') || document.getElementById('rescount');
const moreEl = document.getElementById('res-more') || document.getElementById('more');
const pager = document.getElementById('res-pager');

if (/^\d{2,4}$/.test(code) && list && !U.get('q')) {
  // جوّانا من صفحة التخصصات: الزائر واصل للقسم المطلوب، فالبحث والفلاتر زيادة — بنخفيها
  ['search-form', 'filters', 'loadbar'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
  var shBox = document.querySelector('.sh .search, .searchbar, .search-bar');
  if (shBox) shBox.style.display = 'none';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = n => Number(n || 0).toLocaleString('en-US');
  const PAGE = 24;
  (async () => {
    let rows = [], name = '', partNo = 1, partCount = 1, totalKind = 0;
    const loadPart = n => loadJSON('data/isced/' + code + (n === 1 ? '' : '-' + KIND + '-p' + n) + '.json');
    if (cntEl) cntEl.textContent = 'جارٍ تحميل السجلات…';
    try {
      const head = await loadPart(1);
      if (Array.isArray(head)) { rows = head; }
      else {
        rows = ((head && head.rows) || []);
        partCount = head && head.parts && typeof head.parts === 'object' ? (head.parts[KIND] || 1) : 1;
        totalKind = head && head.count ? (head.count[KIND] || 0) : 0;
      }
      rows = rows.filter(r => r[0] === KIND);
    } catch (e) { rows = []; }
    try {
      const t = (await loadJSON('data/isced.json')).taxonomy;
      name = (t.broad && t.broad[code]) || (t.narrow && t.narrow[code]) || (t.detail && t.detail[code]) || '';
    } catch (e) {}
    const label = code + (name ? ' ' + name : '');
    if (pager) pager.innerHTML = '';
    const banner = '<div class="isced-filter-note">تصفية حسب التصنيف الأكاديمي: <b><bdi dir="rtl">' + esc(label) + '</bdi></b> '
      + '<a href="' + LIST_PAGE + '">إزالة الفلتر</a> <a href="isced/' + code + '.html">صفحة التصنيف</a></div>';
    if (!rows.length) {
      list.innerHTML = '<li class="res-empty"><strong>لا توجد ' + WORD[1] + ' تحت هذا التصنيف — العدد 0.</strong>'
        + '<span>التصنيف <bdi dir="rtl">' + esc(label) + '</bdi> مالوش ' + WORD[1] + ' في الفهرست لحد الآن.</span>'
        + '<span class="empty-actions"><a class="es-btn primary" href="' + LIST_PAGE + '">عرض كل ال' + WORD[1] + '</a> '
        + '<a class="es-btn" href="isced.html">العودة إلى التصنيف الأكاديمي</a></span></li>';
      if (cntEl) cntEl.innerHTML = banner + '<b>0</b> ' + WORD[0];
      if (moreEl) moreEl.style.display = 'none';
      return;
    }
    let shown = 0;
    const draw = () => {
      const next = rows.slice(shown, shown + PAGE);
      list.insertAdjacentHTML('beforeend', next.map(r => {
        const sub = [r[3], r[4], r[5]].filter(Boolean).map(esc).join(' · ');
        const dl = r[7] ? ' <a class="mb" href="' + esc(r[7]) + '" target="_blank" rel="noopener">تحميل</a>' : '';
        return '<article class="card"><div class="ctop"><h4 class="ct"><a href="' + REC + encodeURIComponent(r[1]) + '" dir="auto">' + esc(r[2]) + '</a></h4>'
          + '<div class="badges"><span class="b b-topic">' + esc(label) + '</span></div></div>'
          + (sub ? '<div class="cmeta"><span>' + sub + '</span>' + dl + '</div>' : (dl ? '<div class="cmeta">' + dl + '</div>' : ''))
          + '</article>';
      }).join(''));
      shown += next.length;
      if (cntEl) cntEl.innerHTML = banner + '<b>' + nf(totalKind || rows.length) + '</b> ' + WORD[0] + ' — المعروض ' + nf(shown);
      if (moreEl) {
        const moreAvail = shown < rows.length || partNo < partCount;
        moreEl.style.display = moreAvail ? 'inline-block' : 'none';
        moreEl.textContent = 'عرض المزيد (باقي ' + nf(Math.max(0, (totalKind || rows.length) - shown)) + ')';
        moreEl.onclick = async () => {
          if (shown >= rows.length && partNo < partCount) {
            moreEl.textContent = 'جارٍ التحميل…';
            partNo += 1;
            try {
              const part = await loadPart(partNo);
              if (Array.isArray(part)) rows = rows.concat(part.filter(r => r[0] === KIND));
            } catch (e) {}
          }
          draw();
        };
      }
    };
    list.innerHTML = '';
    draw();
  })();
}
