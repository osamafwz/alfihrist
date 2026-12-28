// Articles listing + search over the sharded index.
import { norm, tokenize, variants, keyFor, shardFile } from './text.js?v=9c589e3f8a';
import { loadJSON } from './gz.js';
import { manifest, records, abstractOf } from './artdata.js';
import { loadFacets, detect } from './facets.js';
import { showZeroHint, clearHint, renderTypeBar } from './xfam.js?v=9c589e3f8a';
import { articleCard } from './rcard.js?v=9c589e3f8a';
import { setJsonLd } from './jsonld.js';
import { srcChip, pdfSourceLabel } from './srcbox.js';

const BASE = 'data/art/';
let PAGE = 40;
document.addEventListener('site-ready', () => { const n = +(window.SITE && window.SITE.limits && window.SITE.limits.cards_per_page || 0); if (n > 0 && n !== PAGE) { PAGE = n; state.page = n; if (state.rows && state.rows.length) render(); } });
function shuffled(a, n) {
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c.slice(0, n);
}

const state = { mf: null, split: [], rows: [], page: PAGE, mode: 'latest', seq: 0, cand: [], t0: 0, facet: null, q: '', hlToks: [], relax: '' };
const $ = s => document.querySelector(s);
function decodeEnt(v) {
  let t = String(v == null ? '' : v);
  const named = { amp: '&', quot: '"', apos: "'", nbsp: '\u00a0', lt: '<', gt: '>' };
  for (let pass = 0; pass < 5; pass++) {
    const before = t;
    t = t.replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } });
    t = t.replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch (e) { return m; } });
    t = t.replace(/&(amp|quot|apos|nbsp|lt|gt);/gi, (m, n) => named[n.toLowerCase()]);
    if (t === before) break;
  }
  return t;
}
const esc = s => decodeEnt(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// تظليل الكلمة المطابقة — تطابق حرفي أو مع سابقة «ال/وال/بال…» بس
function markWords(text, toks) {
  if (!text) return '';
  if (!toks || !toks.length) return esc(text);
  return String(text).split(/([^\p{L}\p{N}]+)/u).map(p => {
    const n = norm(p);
    if (!n) return esc(p);
    const hit = toks.some(t => n === t || variants(n).includes(t) || variants(t).includes(n));
    return hit ? '<mark>' + esc(p) + '</mark>' : esc(p);
  }).join('');
}
const weightOf = m => m & 15;
const yearOf = m => ((m >> 5) & 127) + 1970;
const langOf = m => (m >> 12) & 3;

const qEl = $('#q'), tpEl = $('#topic'), jsEl = $('#journal'), yrEl = $('#year'),
  stEl = $('#sort'), listEl = $('#list'), rcEl = $('#rescount'), moreEl = $('#more');

function emptyMsg(why) {
  if (!document.querySelector('link[href*="isced.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'assets/css/isced.css'; document.head.appendChild(l); }
  const U = new URLSearchParams(location.search), f = [];
  const tv = document.getElementById('topic'); if (tv && tv.value) f.push('التخصص ' + tv.value);
  ['provider','lang','year','journal'].forEach(id => { const e = document.getElementById(id) || document.getElementById(id.slice(0,2)); if (e && e.value) f.push(e.options ? e.options[e.selectedIndex].text : e.value); });
  if (U.get('isced') && !f.length) f.push('التصنيف ' + U.get('isced'));
  const cause = f.length ? '<br>السبب هو الفلتر المختار: <bdi dir="rtl">' + f.join(' + ') + '</bdi>.' : (why ? ' ' + why : '');
  return '<div class="filter-empty"><p>لا توجد نتائج مطابقة.' + cause + '</p><a class="es-btn primary" href="' + location.pathname.split('/').pop() + '">إزالة الفلاتر وعرض الكل</a></div>';
}

function card(a) {
  const toks = state.hlToks || [];
  const internalId = /^(asjp|imamu|uot)-/.test(String(a.doi || ''));
  const src = a.landing || (a.doi && !internalId ? 'https://doi.org/' + a.doi : '');
  const btn = a.pdf
    ? '<a class="mb" href="' + esc(a.pdf) + '" target="_blank" rel="noopener">تحميل ملف PDF</a>'
    : (src ? '<a class="mb" href="' + esc(src) + '" target="_blank" rel="noopener">صفحة المصدر</a>' : '');
  const doiBtn = (a.doi && !internalId)
    ? '<a class="mb" href="' + esc(src) + '" target="_blank" rel="noopener">DOI</a>' : '';
  return articleCard([a.doi, a.title, a.authors || '', a.journal || '', a.issn || '', a.volume || '',
    a.issue || '', a.pages || '', a.year || '', a.lang || '', a.pdf || '', a.landing || ''], {
    titleHtml: markWords(a.title, toks),
    cites: (a.citations && parseInt(a.citations, 10) > 0) ? a.citations + ' استشهاد' : '',
    btns: btn + doiBtn
  });
}

// لوحة الفلاتر تظهر طول ما فيه نتائج — مش مخفية ورا «البحث المخصص»
function revealFilters(has) {
  if (!has) return;
  document.body.classList.remove('cs-closed');
  const b = document.querySelector('.cs-link');
  if (b) b.setAttribute('aria-expanded', 'true');
}

function render() {
  if (window.FHLOAD) window.FHLOAD.end();
  const rows = state.rows;
  const shown = Math.min(state.page, rows.length);
  const qv = (qEl && qEl.value || '').trim();
  if (rows.length || !qv) clearHint(); else showZeroHint(qv, 'articles');
  renderTypeBar(qv, 'articles');
  listEl.innerHTML = rows.slice(0, shown).map(card).join('')
    || emptyMsg('جرّب كلمة أقصر.');
  revealFilters(rows.length > 0);
  const total = (state.statN && state.statN('articles')) || (state.mf ? state.mf.count : 0);
  const fac = state.facet ? '<div class="facet-note">لا توجد نتائج حرفية — هذه مقالات مرتبطة بـ«' + esc(state.facet.label) + '»: ' + esc(state.facet.terms.join(' · ')) + '</div>' : '';
  const nMatch = state.mode === 'latest' ? rows.length : (state.matchTotal != null ? state.matchTotal : rows.length);
  const jTotal = state.mode === 'latest' ? (state.journalTotal || 0) : 0;
  const jLabel = state.journalName ? '«' + esc(state.journalName) + '»' : ('سنة ' + esc(state.journalYear));
  rcEl.innerHTML = (state.mode === 'topic'
    ? 'عرض ' + shown.toLocaleString('en-US') + ' مقالة من تصنيف ' + esc(state.topicLabel || '') + ' · إجمالي ' + (state.topicTotal || rows.length).toLocaleString('en-US') + ' مقالة'
    : state.mode === 'latest'
    ? (jTotal
      ? 'عدد مقالات ' + jLabel + ': <b>' + jTotal.toLocaleString('en-US') + '</b> مقالة — المعروض ' + rows.length.toLocaleString('en-US')
      : rows.length.toLocaleString('en-US') + ' مقالة عشوائية من إجمالي ' + total.toLocaleString('en-US') + ' مقالة')
    : 'عدد المقالات المطابقة: ' + nMatch.toLocaleString('en-US') + ' من ' + total.toLocaleString('en-US') + ' مقالة') + fac;
  const moreRefs = state.mode === 'latest' && state.refs && rows.length < state.refs.length;
  moreEl.style.display = (moreRefs || rows.length > shown || (state.mode === 'latest' && !state.browseDone)) ? 'block' : 'none';
}

// كاش شظايا البحث على مستوى الصفحة: قبل كده كل بحث كان بيعيد تنزيل نفس الشظايا،
// وشظية «ال» لوحدها ~6 ميجا مضغوطة — فالبحث التاني كان بياخد نفس الـ20 ثانية.
const SHARDS = new Map();
async function ensureShards(keys) {
  const need = [...keys].filter(k => !SHARDS.has(k));
  await Promise.all(need.map(async k => {
    try { SHARDS.set(k, await loadJSON(BASE + 'ix/' + shardFile(k) + '.json')); }
    catch (e) { /* ما نcacheش الفشل — محاولة تانية في بحث لاحق */ }
  }));
  const out = {};
  for (const k of keys) if (SHARDS.has(k)) out[k] = SHARDS.get(k);
  return out;
}

// سقف زمني صريح: لو البحث عدّى ١٥ ثانية من غير نتيجة، نقول للمستخدم بصراحة بدل سكوت
function slowNote() {
  const list = document.getElementById('list');
  if (list && list.querySelector('.card')) return;   // النتائج ظهرت خلاص
  if (!rcEl) return;
  rcEl.innerHTML = 'البحث بياخد وقت أطول من المعتاد — بنحمّل فهرس البحث. '
    + 'جرّب كلمة أضيق، أو <a href="" onclick="location.reload();return false;">أعد المحاولة</a>.';
}

function titleFirstRows(rows, q) {
  const toks = tokenize(q || '');
  if (!toks.length) return rows;
  const hit = r => {
    const ws = tokenize(r.title || '');
    return toks.every(t => { const vs = variants(t); return ws.some(w => w === t || vs.includes(w) || variants(w).includes(t)); });
  };
  const a = [], b = [];
  for (const r of rows) (hit(r) ? a : b).push(r);
  return a.concat(b);
}

async function search(q, expanded) {
  const seq0 = state.seq + 1;
  const slow = setTimeout(() => { if (state.seq === seq0) slowNote(); }, 15000);
  try { await searchCore(q, expanded); } finally { clearTimeout(slow); }
}

async function searchCore(q, expanded) {
  const seq = ++state.seq;
  if (!expanded) { state.facet = null; state.q = q; }
  const toks = tokenize(q);
  state.hlToks = toks;
  if (!toks.length) { state.mode = 'latest'; await latest(); return; }
  state.mode = 'search';
  state.refs = null; state.journalName = ''; state.journalYear = ''; state.journalTotal = 0;
  if (window.FHLOAD) window.FHLOAD.begin(listEl);
  const N = state.mf.count;
  const plan = toks.map(t => ({ t, vs: variants(t) }));
  const keys = new Set();
  for (const p of plan) for (const v of p.vs) keys.add(keyFor(v, state.split));
  const buckets = await ensureShards(keys);
  if (seq !== state.seq) return;
  const cand = new Map();
  const perToken = [];
  for (const p of plan) {
    const hits = new Map();
    const seen = new Set();
    for (const v of p.vs) {
      const k = keyFor(v, state.split);
      const b = buckets[k];
      if (!b) continue;
      const list = [];
      if (b[v]) list.push([v, b[v]]);
      for (const [tk, post] of list) {
        if (seen.has(tk)) continue;
        seen.add(tk);
        const df = post.length || 1;
        const idf = Math.log(1 + N / df);
        for (const [s, i, m] of post) {
          const id = s + ':' + i;
          const sc = idf * weightOf(m);
          const cur = hits.get(id) || 0;
          if (sc > cur) hits.set(id, sc);
        }
      }
    }
    perToken.push(hits);
    for (const [id, sc] of hits) {
      const c = cand.get(id) || { id, score: 0, hit: 0 };
      c.score += sc; c.hit += 1;
      cand.set(id, c);
    }
  }
  const jv = jsEl.value, yv = yrEl.value;
  let arr = [...cand.values()];
  // مطابقة تامة: كل كلمات البحث لازم تكون في المقالة — مفيش بادئة ولا «أي كلمة»
  arr = arr.filter(c => c.hit === plan.length);
  arr.sort((a, b) => b.score - a.score || b.hit - a.hit);
  state.matchTotal = arr.length;
  // مع وجود فلتر بنحمّل كل المطابقات (بحد أقصى آمن) عشان الفلتر يشتغل على الكل مش على شرايحة
  const filtering = !!(jv || yv || (tpEl && tpEl.value));
  arr = arr.slice(0, filtering ? 1200 : 160);
  const refs = arr.map(c => { const [s, i] = c.id.split(':'); return [s, parseInt(i, 10)]; });
  const recs = await records(refs);
  if (seq !== state.seq) return;
  let rows = recs.filter(r => (!jv || r.journal === jv) && (!yv || r.year === yv));
  const s = stEl.value;
  if (s === 'rand') rows = shuffled(rows, rows.length);
  if (s === 'new') rows.sort((a, b) => (b.year || 0) - (a.year || 0));
  if (s === 'old') rows.sort((a, b) => (a.year || 0) - (b.year || 0));
  if (s === 'az') rows.sort((a, b) => String(a.title).localeCompare(String(b.title), 'ar'));
  rows = titleFirstRows(rows, q);
  // مسار detect بتاع «لا توجد نتائج حرفية» مالوش لازمة لما يكون فيه فلتر نشط
  if (!rows.length && !expanded && !filtering) {
    await loadFacets();
    const f = detect(q);
    if (f) {
      state.facet = { label: f.label, terms: f.terms.slice(0, 6) };
      return search(f.terms.slice(0, 6).join(' '), true);
    }
  }
  state.rows = await filterByTopic(rows); state.page = PAGE;
  // العدّاد يعكس النتيجة بعد الفلتر
  if (filtering) state.matchTotal = state.rows.length;
  render();
}

async function latest() {
  // حارس تسلسل: لو فلتر أحدث بدأ، النداء القديم ما يكتبش نتيجته فوقه
  // (كان ده سبب ظهور سجل من برّه الفلتر: نتيجة «كل المقالات» بتوصل بعد فلتر arXiv)
  const seq = ++state.seq;
  const tv0 = tpEl && tpEl.value;
  if (tv0) {
    // أكواد المقالات ٤ أرقام (0111…) — للكود الأعرض نجمع قوائم الأبناء بالبادئة
    // ملف التصنيف بيرجع أحيانًا {count, rows, parts} مش مصفوفة — من غير التطبيع ده الفلتر كان بيفشل بصمت
    const asArr = v => (Array.isArray(v) ? v : (v && Array.isArray(v.rows) ? v.rows : []));
    let L = [];
    let topicTotal = 0;
    try {
      const raw = await loadJSON('data/isced/' + tv0 + '.json');
      L = asArr(raw);
      topicTotal = (raw && raw.count && (raw.count.a || raw.count.total)) || 0;
    } catch (e) { L = []; }
    if (!L.some(r => r[0] === 'a') && tv0.length < 4) {
      try {
        const taxDoc = await loadJSON('data/isced.json');
        const tax = (taxDoc && taxDoc.taxonomy) || {};
        const kids = [].concat(Object.keys(tax.narrow || {}), Object.keys(tax.detail || {}))
          .filter(c => c !== tv0 && c.indexOf(tv0) === 0);
        const seen = new Set(); const acc = [];
        for (const c of kids) {
          let arr = [];
          try { arr = asArr(await loadJSON('data/isced/' + c + '.json')); } catch (e) { arr = []; }
          for (const r of arr) if (r[0] === 'a' && !seen.has(r[1])) { seen.add(r[1]); acc.push(r); }
        }
        if (acc.length) L = acc;
      } catch (e) { /* نكمل بالقائمة الأصلية */ }
    }
    if (seq !== state.seq) return;
    state.refs = null; state.journalName = ''; state.journalYear = ''; state.journalTotal = 0;
    const arts = L.filter(r => r[0] === 'a');
    state.mode = 'topic';
    state.topicTotal = topicTotal || arts.length;
    state.topicLabel = (tpEl && tpEl.selectedIndex >= 0 && tpEl.options[tpEl.selectedIndex]) ? tpEl.options[tpEl.selectedIndex].text : tv0;
    state.rows = arts.map(r => ({ doi: r[1], title: r[2], authors: '', journal: r[3] || '', year: '', pdf: '', landing: '', issn: '', volume: '', issue: '', pages: '', citations: '' }));
    state.page = PAGE; render(); return;
  }
  const mf = state.mf;
  const jv = jsEl.value, yv = yrEl.value;
  if (jv || yv) {
    const refs = await facet(jv, yv);
    state.refs = refs;
    state.journalName = jv || '';
    state.journalYear = yv || '';
    state.journalTotal = refs.length;
    setJsonLd({
      '@context': 'https://schema.org', '@type': 'CollectionPage',
      name: (jv ? 'مقالات «' + jv + '»' : 'مقالات سنة ' + yv),
      url: 'https://osamafwz.github.io/alfihrist/articles.html?' + (jv ? 'journal=' + encodeURIComponent(jv) : 'year=' + encodeURIComponent(yv)),
      numberOfItems: refs.length,
      inLanguage: 'ar',
      isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: 'https://osamafwz.github.io/alfihrist/' }
    });
    if (seq !== state.seq) return;
    // الكروت لازم تيجي من نفس نتيجة الفلتر: بنتحقق من المجلة/السنة على السجل نفسه،
    // وبنكمّل من نفس الـrefs. لو مفيش بديل مطابق بيفضل العدد ناقص بصدق (١٩ من ٢٠).
    state.refsUsed = 0;
    const recs = await recordsStrict(PAGE);
    if (seq !== state.seq) return;
    state.rows = await filterByTopic(recs); state.page = PAGE; render(); return;
  }
  state.refs = null; state.journalName = ''; state.journalYear = ''; state.journalTotal = 0;
  const all = shuffled(mf.latest || [], (mf.latest || []).length).map(r => ({
    doi: r[0], title: r[1], authors: r[2], journal: r[3], year: r[4],
    pdf: r[7] || '', landing: '', issn: '', volume: '', issue: '', pages: '', citations: ''
  }));
  if (seq !== state.seq) return;
  state.pool = all; state.poolIdx = 0; state.shardNext = 0;
  const first = await filterByTopic(all.slice(0, 20));
  if (seq !== state.seq) return;
  state.rows = first; state.poolIdx = state.rows.length;
  state.page = Math.max(PAGE, state.rows.length); render();
}

async function facet(journal, year) {
  const key = journal || ('y:' + year);
  const { md5hex } = await import('./md5.js');
  const file = md5hex('f|' + key).slice(0, 2);
  const j = await loadJSON(BASE + 'f/' + file + '.json');
  const list = (j && j[key]) || [];
  return list.map(([s, i]) => [s, i]);
}

async function init() {
  state.mf = await manifest();
  // مصدر واحد لكل أرقام الموقع: data/stats.json (الرئيسية وcounts.js بيقروا منه)
  try { state.stats = await loadJSON('data/stats.json'); } catch (e) { state.stats = null; }
  state.statN = k => (state.stats && Number(state.stats[k])) || 0;
  if (!state.mf) { rcEl.textContent = 'تعذر تحميل بيانات المقالات.'; return; }
  state.split = (state.mf.split || []).slice().sort((a, b) => String(b[0]).length - String(a[0]).length);
  // الفهرس الجديد للمقالات (data/art/ix) هو اللي فيه قواعد split: الكلمة اللي بتبدأ
  // بمفتاح مقسوم بتتقرا من شظية ٣ حروف. من غير القواعد دي كل الكلمات بتتقرا بمفتاح
  // حرفين والشظية مش فيها الكلمة → صفر نتائج كاذب.
  if (!state.split.length) {
    try {
      const mIx = await loadJSON('data/art/ix/manifest.json');
      if (mIx && Array.isArray(mIx.split) && mIx.split.length) state.split = mIx.split.slice().sort((a, b) => String(b[0]).length - String(a[0]).length);
    } catch (e) {}
  }
  // قائمة السنوات: أرقام صحيحة ١٩٠١–٢٠٢٦ بس. المانيفست فيه قيم مشوّهة
  // («2520»، «211-»، «202-»، «200-»، «-000»، «10-0») وكانت بتظهر للمستخدم في القائمة.
  // Bundle 3 year quarantine: valid article years 1500..current+1 only.
  // Manifest also carries 1013/1019/2520/«211-»/«-000» (14 records) and 85,770
  // empty — quarantined values never reach the filter or the displayed range.
  const CURY = new Date().getFullYear();
  const years = Object.entries(state.mf.years || {})
    .filter(([y]) => /^\d{4}$/.test(String(y)) && +y >= 1500 && +y <= CURY + 1)
    .sort((a, b) => Number(b[0]) - Number(a[0]));
  for (const [y] of years) {
    // نص الخيار = السنة بس. الرقم اللي كان جنبها (103,896) كان بيتقري كأنه قيمة السنة
    const o = document.createElement('option'); o.value = y; o.textContent = y;
    yrEl.appendChild(o);
  }
  // البلوك التعريفي فوق الصفحة بيتكتب من المانيفست، مش من أرقام مكتوبة في HTML
  // (كان 641,057 مقالة / 40,852 مجلة / 1013–2520)
  const metaEl = document.querySelector('.phead .meta') || document.querySelector('.meta');
  if (metaEl) {
    const ys = years.map(([y]) => Number(y)).filter(Boolean);
    const rng = ys.length ? Math.min.apply(null, ys) + '–' + Math.max.apply(null, ys) : '';
    const jcount = (state.statN && state.statN('magazines')) || Number(state.mf.journalCount || 0) || (Array.isArray(state.mf.journals) ? state.mf.journals.length : 0);
    const acount = (state.statN && state.statN('articles')) || state.mf.count;
    const nm = n => Number(n || 0).toLocaleString('en-US');
    metaEl.innerHTML = '<span><b>' + nm(acount) + '</b> مقالة</span>'
      + (jcount ? '<span><b>' + nm(jcount) + '</b> مجلة</span>' : '')
      + '<span><b>' + nm(state.mf.withPdf) + '</b> برابط PDF</span>'
      + (rng ? '<span><b>' + rng + '</b> سنة</span>' : '');
  }
  if (jsEl && jsEl.options[0]) jsEl.options[0].textContent = 'كل المجلات (' + (((state.statN && state.statN('magazines')) || state.mf.journalCount || 0)).toLocaleString('en-US') + ')';
  // journals ممكن تيجي قائمة أزواج [اسم، عدد]، وممكن تيجي رقمًا في بعض نسخ المانيفست.
  // أي شكل غير القائمة كان بيرمي "is not iterable" ويوقف الصفحة قبل تحميل أي مقال.
  const jl = Array.isArray(state.mf.journals) ? state.mf.journals : [];
  for (const pair of jl) {
    if (!Array.isArray(pair) || !pair.length) continue;
    const j = pair[0], c = Number(pair[1] || 0);
    if (j == null || j === '') continue;
    const o = document.createElement('option'); o.value = j; o.textContent = j + ' (' + c.toLocaleString('en-US') + ')';
    jsEl.appendChild(o);
  }
  if (tpEl) { fillTopics(); }
  const U = new URLSearchParams(location.search);
  if (U.get('q')) qEl.value = U.get('q');
  if (tpEl && U.get('isced') && /^\d{2,4}$/.test(U.get('isced'))) {
    const v = U.get('isced');
    if (![...tpEl.options].some(o => o.value === v)) { const o = document.createElement('option'); o.value = v; o.textContent = 'تخصص ' + v; tpEl.appendChild(o); }
    tpEl.value = v;
  }
  if (U.get('journal')) {
    const v = U.get('journal');
    if (![...jsEl.options].some(o => o.value === v)) {
      const o = document.createElement('option'); o.value = v; o.textContent = v; jsEl.appendChild(o);
    }
    jsEl.value = v;
  }
  if (U.get('year')) yrEl.value = U.get('year');
  if (qEl.value.trim()) await search(qEl.value); else await latest();
}

/* ---------- فلتر التخصص (ISCED-F 2013) ---------- */
let ISCED = null, AMAP = null, topicsReady = false;

async function fillTopics() {
  if (topicsReady) return;
  topicsReady = true;
  try {
    ISCED = await loadJSON('data/isced.json');
    const b = (ISCED && ISCED.taxonomy && ISCED.taxonomy.broad) || {};
    for (const code of Object.keys(b)) {
      const o = document.createElement('option');
      o.value = code; o.textContent = code + ' ' + b[code];
      tpEl.appendChild(o);
    }
    tpEl.title = 'تصنيف ISCED-F 2013';
  } catch (e) { /* الفلتر يفضل معطّل والبحث يكمل */ }
}

async function topicCodeOf(doi) {
  if (!AMAP) {
    try { AMAP = await loadJSON('data/isced/amap.json'); } catch (e) { AMAP = {}; }
  }
  const c = AMAP && AMAP[doi];
  return c ? String(c) : '';
}

// يجيب كروت من نفس نتيجة الفلتر بس — ولو السجل مش مطابق للمجلة/السنة يتشال
// بدل ما نحط سجل من برّه الفلتر. العدد الناقص بيفضل ناقص بصدق.
async function recordsStrict(want, exclude) {
  const jv = state.journalName || '', yv = state.journalYear || '';
  const refs = state.refs || [];
  const out = [];
  const skip = exclude instanceof Set ? exclude : new Set();
  let guard = 0;
  while (out.length < want && state.refsUsed < refs.length && guard++ < 40) {
    const chunk = refs.slice(state.refsUsed, state.refsUsed + Math.max(want - out.length, 20));
    state.refsUsed += chunk.length;
    const recs = await records(chunk);
    for (const r of recs) {
      if (jv && norm(r.journal) !== norm(jv)) continue;
      if (yv && String(r.year) !== String(yv)) continue;
      if (skip.has(r.doi)) continue;
      skip.add(r.doi); out.push(r);
      if (out.length >= want) break;
    }
  }
  return out;
}

async function filterByTopic(rows) {
  const t = tpEl && tpEl.value;
  if (!t) return rows;
  const out = [];
  for (const r of rows) {
    const c = await topicCodeOf(r.doi);
    if (c && c.startsWith(t)) out.push(r);
  }
  return out;
}

let timer = null;
const debounce = () => { state.strict = false; state.relax = ''; clearTimeout(timer); timer = setTimeout(() => { state.page = PAGE; qEl.value.trim() ? search(qEl.value) : latest(); }, 220); };
document.addEventListener('submit', e => {
  if (!qEl || !e.target.contains(qEl)) return;
  e.preventDefault();
  state.strict = true; state.relax = ''; state.page = PAGE;
  qEl.value.trim() ? search(qEl.value) : latest();
});
// تغيير أي فلتر يعيد النتائج فورًا
['topic','journal','year','sort'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('change', () => {
    state.page = PAGE;
    // نفس مسار زرار «ابحث» بالظبط (بحث حرفي strict) عشان الفلتر يغيّر الفلتر بس مش معنى الكلمة
    state.strict = true; state.relax = '';
    qEl.value.trim() ? search(qEl.value) : latest();
  });
});
if (moreEl) moreEl.addEventListener('click', async () => {
  if (state.mode === 'latest' && state.pool) {
    moreEl.disabled = true;
    let take = state.pool.slice(state.poolIdx, state.poolIdx + 20);
    while (!take.length && state.shardNext < 4096) {
      const k = state.shardNext.toString(16).padStart(3, '0'); state.shardNext++;
      try {
        const arr = await loadJSON('data/art/meta/' + k + '.json');
        if (Array.isArray(arr) && arr.length) {
          const seen = new Set(state.rows.map(r => r.doi));
          const add = arr.map(a => ({ doi: a[0], title: a[1], authors: a[2] || '', journal: a[3] || '', year: a[8] || '', pdf: a[10] || '', landing: a[11] || '', issn: a[4] || '', volume: a[5] || '', issue: a[6] || '', pages: a[7] || '', citations: '' })).filter(o => o.doi && !seen.has(o.doi));
          if (add.length) { state.pool = state.pool.concat(add); state.poolIdx = state.pool.length - add.length; take = state.pool.slice(state.poolIdx, state.poolIdx + 20); }
        }
      } catch (e) { /* شارد ناقص */ }
    }
    moreEl.disabled = false;
    if (!take.length) {
      state.browseDone = true;
      moreEl.style.display = 'none';
      if (!document.getElementById('browse-end')) { const p = document.createElement('p'); p.id = 'browse-end'; p.className = 'rescount'; p.textContent = 'دي كل السجلات.'; moreEl.parentNode.insertBefore(p, moreEl.nextSibling); }
      return;
    }
    state.poolIdx += take.length;
    state.rows = state.rows.concat(take);
    state.page = state.rows.length;
    render();
    return;
  }
  if (state.mode === 'latest' && state.refs && state.rows.length < state.refs.length) {
    const next = await recordsStrict(PAGE, new Set(state.rows.map(r => r.doi)));
    if (!next.length) { state.browseDone = true; }
    state.rows = state.rows.concat(next);
    state.page += PAGE;
    render();
    return;
  }
  state.page += PAGE; render();
});
const resetEl = document.getElementById('reset');
if (resetEl) resetEl.addEventListener('click', () => {
  qEl.value = ''; if (tpEl) tpEl.value = ''; jsEl.value = ''; yrEl.value = ''; stEl.value = 'new';
  state.page = PAGE; latest();
});

// تسخين شظية «ال» (أكتر شظية بتتطلب) بعد ما الصفحة تخلص — أول بحث يبقى أسرع
function warmShard() {
  try {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => { ensureShards(['ال']); }, { timeout: 4000 });
    else setTimeout(() => { ensureShards(['ال']); }, 2500);
  } catch (e) {}
}

if (!new URLSearchParams(location.search).get('isced')) init().then(warmShard, warmShard);
