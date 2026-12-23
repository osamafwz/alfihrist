// قائمة سجلات مجال ISCED واحد: تحميل + عرض 40 في المرة.
import { loadJSON } from './gz.js';
import { recordCard } from './rcard.js';
const holder = document.querySelector('[data-code]');
const code = new URLSearchParams(location.search).get('code') || (holder && holder.getAttribute('data-code')) || '';
const listEl = document.getElementById('isced-list');
const moreEl = document.getElementById('isced-more');
const cntEl = document.getElementById('isced-shown');
const PAGE = 24;
let all = [], kind = '';
let rows = [], shown = 0;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n || 0).toLocaleString('en-US');

function href(r) {
  if (r[0] === 't') return '../thesis.html?id=' + encodeURIComponent(r[1]);
  if (r[0] === 'b') return '../book.html?id=' + encodeURIComponent(r[1]);
  return '../article.html?doi=' + encodeURIComponent(r[1]);
}
const typeLabel = r => (r[0] === 't' ? 'رسالة' : r[0] === 'b' ? 'كتاب' : 'مقالة');

function setKind(k) {
  kind = k; rows = k ? all.filter(r => r[0] === k) : all; shown = 0; listEl.innerHTML = '';
  document.querySelectorAll('.isced-chip').forEach(b => b.classList.toggle('on', b.getAttribute('data-k') === k));
  render();
}
function chips() {
  const cnt = { t: 0, b: 0, a: 0 }; all.forEach(r => { cnt[r[0]]++; });
  const L = [['', 'الكل', all.length], ['t', 'رسائل', cnt.t], ['b', 'كتب', cnt.b], ['a', 'مقالات', cnt.a]].filter(x => x[0] === '' || x[2] > 0);
  if (L.length < 3) return;
  const bar = document.createElement('div'); bar.className = 'isced-chips';
  bar.innerHTML = L.map(x => '<button type="button" class="isced-chip' + (x[0] === '' ? ' on' : '') + '" data-k="' + x[0] + '">' + x[1] + ' (' + nf(x[2]) + ')</button>').join('');
  listEl.parentNode.insertBefore(bar, listEl);
  bar.addEventListener('click', e => { const b = e.target.closest('.isced-chip'); if (b) setKind(b.getAttribute('data-k')); });
}
function card(r) {
  const path = r[0] === 't' ? '../thesis.html?id=' + encodeURIComponent(r[1])
    : r[0] === 'b' ? '../book.html?id=' + encodeURIComponent(r[1])
    : '../article.html?doi=' + encodeURIComponent(r[1]);
  const extra = r[7] ? '<a class="mb" href="' + esc(r[7]) + '" target="_blank" rel="noopener">تحميل</a>' : '';
  return recordCard({
    href: path,
    title: r[2],
    badges: [[typeLabel(r), 'b-type'], [r[5] || '', 'b-year']],
    meta: [{ t: r[4] || '', a: 1 }, { t: r[6] || '' }],
    source: r[3] || '',
    extra: extra,
    btn: 'افتح السجل'
  });
}
function render() {
  const next = rows.slice(shown, shown + PAGE);
  listEl.insertAdjacentHTML('beforeend', next.map(r =>
    '<li class="isced-row" style="min-height:0;padding:0;border:0;display:block;background:none">' + card(r) + '</li>'
  ).join(''));
  shown += next.length;
  if (cntEl) cntEl.textContent = nf(shown) + ' من ' + nf(total || rows.length);
  const moreAvailable = shown < rows.length || pendingKind();
  if (moreEl) moreEl.style.display = moreAvailable ? 'block' : 'none';
}

function pendingKind() {
  const ks = kind ? [kind] : ['t', 'b', 'a'];
  return ks.find(k => nextPart[k] <= (partsOf[k] || 1)) || null;
}

async function renderMore() {
  if (shown >= rows.length) {
    const k = pendingKind();
    if (k) {
      if (moreEl) moreEl.textContent = 'جارٍ التحميل…';
      const n = nextPart[k];
      nextPart[k] = n + 1;
      try {
        const part = await loadPart(k, n);
        if (Array.isArray(part)) { rows = rows.concat(part); all = rows; }
      } catch (e) {}
      if (moreEl) moreEl.textContent = 'المزيد';
    }
  }
  render();
}

let total = 0, partsOf = { t: 1, b: 1, a: 1 }, nextPart = { t: 2, b: 2, a: 2 };
async function loadPart(kind, n) {
  return loadJSON('../data/isced/' + encodeURIComponent(code) + '-' + kind + '-p' + n + '.json');
}
async function init() {
  if (!listEl) return;
  // مؤشر تحميل فوري بدل صفحة ساكتة
  if (cntEl) cntEl.textContent = 'جارٍ تحميل سجلات التصنيف…';
  let failed = false;
  try {
    const head = await loadJSON('../data/isced/' + encodeURIComponent(code) + '.json');
    if (!head) failed = true;
    if (Array.isArray(head)) { rows = head; }
    else {
      rows = (head && head.rows) || [];
      if (head && head.parts && typeof head.parts === 'object') { partsOf = Object.assign({ t: 1, b: 1, a: 1 }, head.parts); }
      total = (head && head.count && head.count.total) || rows.length;
    }
    all = rows;
  } catch (e) { rows = []; failed = true; }
  if (!Array.isArray(rows) || !rows.length) {
    if (failed) {
      // فشل تحميل مش «صفر سجلات» — لازم الزائر يعرف ويعيد المحاولة
      if (cntEl) cntEl.textContent = 'تعذّر التحميل';
      listEl.innerHTML = '<li class="isced-row"><span>تعذّر تحميل سجلات التصنيف دلوقتي — المشكلة في التحميل مش في السجلات. '
        + '<a href="">إعادة المحاولة</a></span></li>';
    } else {
      listEl.innerHTML = '<li class="isced-row"><span>لا توجد سجلات في هذا المجال.</span></li>';
    }
    if (moreEl) moreEl.style.display = 'none';
    return;
  }
  if (code === 'unc') {
    listEl.insertAdjacentHTML('beforebegin', '<p class="rescount">القائمة مختصرة: أول ' + nf(rows.length) + ' سجل غير مصنّف (العدد الكلي في الأعلى).</p>');
  }
  chips();
  render();
}
if (moreEl) moreEl.addEventListener('click', renderMore);
init();
