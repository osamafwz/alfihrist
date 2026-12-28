// صفحة المجلات: قائمة كاملة من ملف واحد (data/art/journals.json — ~٢٩ كيلو مضغوط)،
// عرض ٥٠٠ في المرة بزر «المزيد»، وبحث فوري داخل الأسماء.
import { loadJSON } from './gz.js';

const PAGE = 500;
const ml = document.getElementById('ml');
const moreBtn = document.getElementById('magMore');
const moreWrap = document.getElementById('magMoreWrap');
const rcEl = document.getElementById('rescount');
const qEl = document.getElementById('mq');
const form = document.getElementById('search-form');

const escHtml = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n || 0).toLocaleString('en-US');
const norm = s => String(s == null ? '' : s).toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ').trim();

let ALL = [];      // [[الاسم، عدد المقالات], …] مرتّبة تنازليًا من الملف
let VIEW = [];     // بعد فلترة البحث
let shown = 0;
let ready = false;

// Bundle 3: not every source is a journal (arXiv, universities, WHO_EMRO,
// iasj-journal-<id>, URL-as-name). Label honestly instead of «مجلة» for all.
function sourceKind(name) {
  const n = String(name || '');
  if (/arxiv/i.test(n)) return 'مستودع مسودات';
  if (/who[_ ]?emro|world health organization/i.test(n)) return 'منظمة دولية';
  if (/^iasj-journal-\d+$/.test(n)) return 'مجلة (معرّف IASJ)';
  if (/^https?:\/\//.test(n)) return 'مصدر إلكتروني';
  if (/university|جامعة|polytechnic/i.test(n)) return 'جامعة/مؤسسة';
  return 'مجلة';
}
function cardHtml(name, count) {
  return '<div class="ctop"><h4 class="ct"><bdi class="mag-name">' + escHtml(name) + '</bdi></h4>'
    + '<div class="badges"><span class="b b-type">' + escHtml(sourceKind(name)) + '</span></div></div>'
    + (count ? '<div class="cm"><span class="mag-count">' + nf(count) + ' مقالة</span></div>' : '')
    + '<div class="cf"><span class="cs"></span><div class="ca"><a class="mb dl" href="articles.html?journal='
    + encodeURIComponent(name) + '">عرض المقالات</a></div></div>';
}

function rowEl(name, count) {
  const el = document.createElement('div');
  el.className = 'mag-row card';
  el.setAttribute('data-ready', '1');
  el.setAttribute('data-n', name);
  el.innerHTML = cardHtml(name, count);
  return el;
}

// الصفوف اللي بتيجي من الخادم فيها الاسم في data-n ومفيش نص جواها: بتظهر **فاضية**
// لحد ما journals.json يوصل (وكانت تفضل فاضية والبحث ميت لو التحميل اتأخر أو فشل).
// بنكتب الأسماء فورًا بنفس شكل الكارت، وبنستخدمها كقائمة مبدئية للبحث.
function fillStaticRows() {
  if (!ml) return 0;
  const rows = [...ml.querySelectorAll('.mag-row[data-n]')];
  rows.forEach(row => {
    if (!row.children.length) {
      row.innerHTML = cardHtml(row.getAttribute('data-n'), Number(row.getAttribute('data-c')) || 0);
    }
  });
  return rows.length;
}
const staticCount = fillStaticRows();
if (staticCount) {
  ALL = [...ml.querySelectorAll('.mag-row[data-n]')].map(r => [r.getAttribute('data-n'), Number(r.getAttribute('data-c')) || 0]);
  VIEW = ALL.slice();
  shown = staticCount;
}

function paintCount() {
  if (!rcEl) return;
  const q = qEl ? qEl.value.trim() : '';
  const txt = q
    ? '<b>' + nf(VIEW.length) + '</b> مجلة مطابقة لـ «' + escHtml(q) + '»'
      + (VIEW.length > shown ? ' — المعروض ' + nf(shown) : '')
    : '<b>' + nf(VIEW.length) + '</b> مجلة في الفهرس'
      + (VIEW.length > shown ? ' — المعروض ' + nf(shown) : '');
  rcEl.innerHTML = txt;
}

function paintMore() {
  if (!moreBtn || !moreWrap) return;
  const left = VIEW.length - shown;
  moreWrap.style.display = left > 0 ? 'block' : 'none';
  moreBtn.disabled = false;
  moreBtn.textContent = left > 0 ? 'المزيد (باقي ' + nf(left) + ')' : 'المزيد';
}

function appendNext() {
  if (!ml || shown >= VIEW.length) return;
  const slice = VIEW.slice(shown, shown + PAGE);
  const frag = document.createDocumentFragment();
  slice.forEach(([name, count]) => frag.appendChild(rowEl(name, count)));
  ml.appendChild(frag);
  shown += slice.length;
  paintCount();
  paintMore();
}

function applyFilter() {
  const q = norm(qEl ? qEl.value : '');
  VIEW = q ? ALL.filter(([name]) => norm(name).includes(q)) : ALL.slice();
  shown = 0;
  if (ml) ml.innerHTML = '';
  appendNext();
}

async function loadAll() {
  // مصدر واحد لكل الموقع: نسخة الموقع من journals.json (الأسماء المنضّفة، 10,132 مجلة)
  // — نفس الرقم اللي في stats.json وفي فلتر المجلات بصفحة المقالات.
  // نسخة موقع البيانات (40,192 اسم خام) بقت احتياطي أخير بس.
  const urls = ['data/art/journals.json', 'https://osamafwz.github.io/alfihrist-data/data/art/journals.json'];
  for (const u of urls) {
    let d = null;
    try { d = await loadJSON(u); } catch (e) { d = null; }
    if (Array.isArray(d) && d.length) return d.filter(x => Array.isArray(x) && x[0]);
    if (d && Array.isArray(d.journals) && d.journals.length) return d.journals.filter(x => Array.isArray(x) && x[0]);
  }
  return null;
}

async function init() {
  if (!ml) return;
  const data = await loadAll();
  if (!data) {
    // فشل تحميل ≠ قائمة فاضية: نقولها بصراحة ونخلي زرار إعادة المحاولة
    if (rcEl) rcEl.innerHTML = 'تعذّر تحميل قائمة المجلات دلوقتي — <a href="">إعادة المحاولة</a>';
    if (moreWrap) moreWrap.style.display = 'none';
    return;
  }
  ALL = data;
  ready = true;
  VIEW = ALL.slice();
  // البلوك التعريفي فوق الصفحة فيه أرقام مكتوبة في HTML (2,113 / 41,192) وبتتناقض مع القائمة الحقيقية.
  // بنكتبه من نفس مصدر العدّاد، عشان ما يفضلش رقم قديم على الصفحة.
  const meta = document.querySelector('.meta');
  if (meta) {
    meta.innerHTML = '<span><b>' + nf(ALL.length) + '</b> مجلة في الفهرس</span>'
      + '<span><b>بحث</b> بالاسم بضغطة</span>'
      + '<span><b>' + nf(ALL.filter(([, c]) => c > 0).length) + '</b> مجلة لها مقالات مفهرسة</span>';
  }
  // لو الصفحة فيها صفوف جاهزة من الخادم، بنستبدلها بالقائمة الحقيقية
  ml.innerHTML = '';
  shown = 0;
  const q0 = new URLSearchParams(location.search).get('q') || '';
  if (q0 && qEl) qEl.value = q0;
  const cur = (qEl && qEl.value.trim()) || '';
  if (cur) applyFilter(); else appendNext();
}

if (moreBtn) moreBtn.addEventListener('click', () => { moreBtn.disabled = true; appendNext(); });
if (qEl) {
  let t = null;
  qEl.addEventListener('input', () => { clearTimeout(t); t = setTimeout(applyFilter, 180); });
}
if (form) form.addEventListener('submit', e => { e.preventDefault(); applyFilter(); });

init();
