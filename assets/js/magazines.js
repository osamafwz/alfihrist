// صفحة المجلات: أول 20 مجلة في الصفحة، والباقي ملفات JSON بزر «المزيد»،
// والبحث بضغطة «ابحث الآن» على كل المجلات (مش فلترة فورية).
import { tokenize, variants, norm } from './text.js?v=fbc89165ab';

const escHtml = function (v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
};
const nf = function (n) { return Number(n).toLocaleString('en-US'); };

function cardHtml(name, count) {
  return '<div class="ctop"><h4 class="ct"><bdi class="mag-name">' + escHtml(name) + '</bdi></h4>'
    + '<div class="badges"><span class="b b-type">مجلة</span></div></div>'
    + (count ? '<div class="cm"><span class="mag-count">' + escHtml(count) + '</span></div>' : '')
    + '<div class="cf"><span class="cs"></span><div class="ca"><a class="mb dl" href="articles.html?journal='
    + encodeURIComponent(name) + '">عرض المقالات</a></div></div>';
}

function dress(el, name, count) {
  el.classList.add('card');
  el.innerHTML = cardHtml(name, count);
  el.setAttribute('data-ready', '1');
}

const ml = document.getElementById('ml');
const moreBtn = document.getElementById('magMore');
const moreWrap = document.getElementById('magMoreWrap');
const rcEl = document.getElementById('rescount');

let shownCount = 0;
function dressAll(scope) {
  (scope || ml).querySelectorAll('.mag-row').forEach(function (el) {
    if (el.getAttribute('data-ready')) return;
    dress(el, el.getAttribute('data-n') || '', el.getAttribute('data-c') || '');
  });
  shownCount = ml.querySelectorAll('.mag-row').length;
}

if (ml) dressAll();

if (moreBtn) {
  moreBtn.addEventListener('click', function () {
    var n = moreBtn.getAttribute('data-next');
    moreBtn.disabled = true;
    moreBtn.textContent = 'جارٍ التحميل…';
    fetch('data/list/mags-' + n + '.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (items) {
      if (!items || !items.length) { moreBtn.textContent = 'لا مزيد'; moreWrap.style.display = 'none'; return; }
      var box = document.createElement('div');
      box.innerHTML = items.join('');
      Array.prototype.slice.call(box.children).forEach(function (el) { ml.appendChild(el); });
      dressAll();
      if (items.length < 20) { moreBtn.textContent = 'لا مزيد'; moreWrap.style.display = 'none'; return; }
      moreBtn.setAttribute('data-next', String(Number(n) + 1));
      moreBtn.disabled = false;
      moreBtn.textContent = 'المزيد';
    }).catch(function () { moreBtn.disabled = false; moreBtn.textContent = 'المزيد'; });
  });
}

let allPromise = null;
function allMags() {
  if (!allPromise) {
    allPromise = fetch('data/list/mags-all.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }
  return allPromise;
}

function runSearch(q) {
  var toks = Array.from(new Set(tokenize(q))).filter(Boolean);
  if (!toks.length) { location.href = 'magazines.html'; return; }
  if (window.FHLOAD) window.FHLOAD.start(ml);
  allMags().then(function (all) {
    var hits = all.filter(function (row) {
      var nm = norm(row[0]);
      return toks.every(function (t) {
        return variants(t).some(function (v) { return nm.indexOf(v) >= 0; });
      });
    });
    ml.innerHTML = hits.map(function (row) { return '<div class="mag-row" data-n="' + escHtml(row[0]) + '" data-c="' + escHtml(row[1]) + '"></div>'; }).join('');
    dressAll();
    if (moreWrap) moreWrap.style.display = 'none';
    if (rcEl) {
      rcEl.innerHTML = hits.length
        ? 'عدد المجلات المطابقة: <b>' + nf(hits.length) + '</b> من ' + nf(all.length) + ' مجلة'
        : 'لا توجد مجلات مطابقة لكلمة «' + escHtml(String(q).trim()) + '» — جرّب كلمة أقل.';
    }
    if (window.FHLOAD) window.FHLOAD.end();
  });
}

var form = document.getElementById('search-form');
var mq = document.getElementById('mq');
if (form) {
  form.addEventListener('submit', function (e) { e.preventDefault(); runSearch(mq ? mq.value : ''); });
}
if (mq) {
  var q0 = new URLSearchParams(location.search).get('q');
  if (q0) { mq.value = q0; runSearch(q0); }
}
