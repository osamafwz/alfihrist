// Books listing + search over the sharded book index (ACO).
import { norm, tokenize, variants, keyFor, shardFile } from './text.js?v=9c589e3f8a';
import { loadJSON } from './gz.js';
import { loadFacets, detect } from './facets.js';
import { cleanPublisher, cleanDate, fileLabel } from './bookdata.js?v=9c589e3f8a';
import { srcChip } from './srcbox.js';
import { bookCard } from './rcard.js?v=9c589e3f8a';
import { showZeroHint, clearHint, renderTypeBar, phrase, worksFromRefs } from './xfam.js?v=9c589e3f8a';

const BASE = 'data/books/';
let PAGE = 30;
document.addEventListener('site-ready', () => { const n = +(window.SITE && window.SITE.limits && window.SITE.limits.cards_per_page || 0); if (n > 0 && n !== PAGE) { PAGE = n; state.page = n; if (state.rows && state.rows.length) render(); } });
const $ = id => document.getElementById(id);
const esc = s => decodeEnt(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n || 0).toLocaleString('en-US');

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

const FIELDS = ['id', 'title', 'author', 'publisher', 'place', 'date', 'language', 'pages', 'subject', 'handle', 'pdfLo', 'pdfHi', 'provider', 'sizes', 'fileKind'];
const cache = new Map();
const state = { mf: null, split: [], rows: [], page: PAGE, mode: 'latest', seq: 0, facet: null, q: '', hlToks: [], relax: '' };

// عناوين تالفة من المصدر («للتحميل اضغط هنا»، «غير محدد»…): بنحاول نستخرج عنوان حقيقي
// من اسم ملف الـPDF، ولو مش ممكن السجل يفضل موجود لكن ما يظهرش في التصفح العشوائي.
const JUNK_TITLE = /^(للتحميل\s*اضغط\s*هنا|اضغط\s*هنا|تحميل|تحميل\s*الملف|غير\s*محدد|غير\s*معروف|بدون\s*عنوان|untitled|document|document\s*\d*|pdf|file|download|click\s*here)$/i;
function isJunkTitle(t) { return !String(t == null ? '' : t).trim() || JUNK_TITLE.test(String(t).trim()); }
function titleFromUrl(u) {
  if (!u) return '';
  let s = String(u).split(/[?#]/)[0];
  s = s.substring(s.lastIndexOf('/') + 1);
  try { s = decodeURIComponent(s); } catch (e) {}
  s = s.replace(/\.(pdf|txt|docx?|zip|rar)$/i, '').replace(/[_+]+/g, ' ').trim();
  if (!s || s.length < 3 || /^[\d\s._-]+$/.test(s) || isJunkTitle(s)) return '';
  return s;
}
function fixTitle(o) {
  if (isJunkTitle(o.title)) {
    const alt = titleFromUrl(o.pdfLo) || titleFromUrl(o.pdfHi) || titleFromUrl(o.handle);
    if (alt) o.title = alt;
  }
  return o;
}

function toObj(a) {
  const o = {};
  FIELDS.forEach((f, i) => { o[f] = a[i] === undefined ? '' : a[i]; });
  return fixTitle(o);
}


// تنظيف العنوان: نشيل الرموز المعلقة في الآخر ونفصل العنوان الفرعي بعد النقطتين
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

function cleanTitle(t) {
  t = decodeEnt(t);
  let x = String(t || '').replace(/[\s=:،,.;·\-–—]+$/u, '').trim();
  return x;
}
function splitTitle(t) {
  const m = cleanTitle(t).match(/^(.*?)\s*[:：]\s*(.+)$/);
  return m ? { main: m[1].trim(), sub: m[2].trim() } : { main: cleanTitle(t), sub: '' };
}
// مفتاح التجميع: عنوان عربي مطبع + مؤلف مطبع
function groupKey(b) {
  const t = norm(splitTitle(cleanTitle(b.title)).main).replace(/\s+/g, '');
  const a = norm(String(b.author || '').split(/[;,،]/)[0]).replace(/\s+/g, '');
  return (t || norm(b.title)) + '|' + a;
}
function groupRows(rows) {
  const out = [], byKey = new Map();
  for (const b of rows) {
    const k = groupKey(b);
    const hit = byKey.get(k);
    if (hit) {
      hit.copies.push(b);
    } else {
      const g = Object.assign({}, b);
      g.copies = [b];
      byKey.set(k, g); out.push(g);
    }
  }
  return out;
}

function emptyMsg(why) {
  if (!document.querySelector('link[href*="isced.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'assets/css/isced.css'; document.head.appendChild(l); }
  const U = new URLSearchParams(location.search), f = [];
  const tv = document.getElementById('topic'); if (tv && tv.value) f.push('التخصص ' + tv.value);
  ['provider','lang','year','journal'].forEach(id => { const e = document.getElementById(id) || document.getElementById(id.slice(0,2)); if (e && e.value) f.push(e.options ? e.options[e.selectedIndex].text : e.value); });
  if (U.get('isced') && !f.length) f.push('التصنيف ' + U.get('isced'));
  const cause = f.length ? '<br>السبب هو الفلتر المختار: <bdi dir="rtl">' + f.join(' + ') + '</bdi>.' : (why ? ' ' + why : '');
  return '<div class="filter-empty"><p>لا توجد نتائج مطابقة.' + cause + '</p><a class="es-btn primary" href="' + location.pathname.split('/').pop() + '">إزالة الفلاتر وعرض الكل</a></div>';
}

function card(b) {
  const raw = [];
  if (b.publisher) raw.push(b.publisher);
  if (b.place) raw.push(b.place);
  if (b.date) raw.push(b.date);
  // ACO repeats the place inside the publisher ("Cairo" / "Maktabat ... Cairo"):
  // keep one copy so the line does not read CairoCairo.
  const seen = new Set();
  const uniq = raw.filter(v => {
    const k = String(v).trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const parts = uniq.filter((v, i) => {
    const low = String(v).trim().toLowerCase();
    return !uniq.some((o, j) => j !== i && String(o).trim().toLowerCase().includes(low));
  });
  let lo = b.pdfLo ? '<a class="mb" href="' + esc(b.pdfLo) + '" target="_blank" rel="noopener">' + fileLabel(b) + '</a>' : '';
  if (!b.pdfLo && !b.pdfHi) lo = '<button type="button" class="mb" data-read="' + esc(b.id) + '">' + fileLabel(b) + '</button>';
  if (/^shamela-/.test(String(b.id || ''))) {
    const sid = String(b.id).replace('shamela-', '');
    lo = '<a class="mb" href="print.html?id=' + encodeURIComponent(sid) + '">حمّل PDF</a>';
  }
  const st = splitTitle(cleanTitle(b.title));
  const mainTitle = st.main || String(b.title || '').trim() || String(b.handle || b.id || '');
  const toks = state.hlToks || [];
  const titleHtml = markWords(mainTitle, toks)
    + (st.sub ? '<span class="bk-sub"> — ' + markWords(st.sub, toks) + '</span>' : '');
  let copiesHtml = '';
  if (b.copies && b.copies.length > 1) {
    copiesHtml = '<details class="bk-copies-wrap"><summary>' + b.copies.length + ' نسخ في مكتبات مختلفة</summary><ul class="bk-copies">' + b.copies.map(c =>
      '<li><span>' + esc(c.provider || '') + '</span>'
      + (c.pdfLo ? ' <a href="' + esc(c.pdfLo) + '" target="_blank" rel="noopener">PDF</a>' : '')
      + (c.handle ? ' <a href="' + esc(c.handle) + '" target="_blank" rel="noopener">المصدر</a>' : '')
      + ' <a href="book.html?id=' + encodeURIComponent(c.id) + '">تفاصيل</a></li>').join('') + '</ul></details>';
  }
  // سنة ميلادية واحدة للشارة، وتفاصيل التاريخ الكاملة (هجري/ميلادي) تفضل في سطر المطبعة
  const gYear = (function () {
    const t = String(b.date || '').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0));
    const g = (t.match(/\d{4}/g) || []).map(Number).filter(n => n >= 1500 && n <= 2100);
    return g.length ? String(g[g.length - 1]) : '';
  })();
  return bookCard([b.id, decodeEnt(mainTitle), decodeEnt(b.author || ''), decodeEnt(b.publisher || ''),
    decodeEnt(b.place || ''), cleanDate(b.date), b.language || '', b.pages || '', decodeEnt(b.subject || ''),
    b.handle || '', b.pdfLo || '', b.pdfHi || '', decodeEnt(b.provider || '')], {
    titleHtml: titleHtml,
    year: gYear,
    copies: (b.copies && b.copies.length > 1) ? b.copies.length + ' نسخ' : '',
    btns: lo,
    after: copiesHtml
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
  const qv = ($('q') && $('q').value || '').trim();
  if (rows.length || !qv) clearHint(); else showZeroHint(qv, 'books');
  renderTypeBar(qv, 'books');
  $('list').innerHTML = rows.slice(0, shown).map(card).join('')
    || emptyMsg();
  revealFilters(rows.length > 0);
  const total = (state.stats && Number(state.stats.books)) || (state.mf ? (state.mf.groups || state.mf.count) : 0);
  const copies = rows.reduce((n, b) => n + ((b.copies && b.copies.length) || 1), 0);
  const fac = state.facet ? '<div class="facet-note">لا توجد نتائج حرفية — هذه كتب مرتبطة بـ«' + esc(state.facet.label) + '»: ' + esc(state.facet.terms.join(' · ')) + '</div>' : '';
  // لو حساب الأعمال رجّع صفر وعندنا صفوف معروضة، نعتمد عدد الصفوف — مايصحّش نقول «0» وفي نتائج على الشاشة
  const worksN = (state.mode === 'latest' || state.mode === 'topic') ? rows.length : (state.worksTotal || rows.length);
  const copiesN = (state.mode === 'latest' || state.mode === 'topic') ? copies : (state.matchTotal || copies);
  const rcTxt = (state.mode === 'topic'
    ? 'عرض ' + rows.length + ' كتابًا من تصنيف ' + esc(state.topicLabel || '') + ' · إجمالي ' + nf(state.topicTotal || rows.length) + ' كتاب'
    : state.mode === 'latest'
    ? 'عرض ' + rows.length + ' كتابًا عشوائيًا من إجمالي ' + nf(total) + ' كتاب'
    : (worksN
      ? 'عدد الكتب المطابقة: ' + phrase(worksN, ['كتاب واحد', 'كتابان', 'كتب', 'كتاب'])
        + ' · ' + phrase(copiesN, ['نسخة واحدة', 'نسختان', 'نسخ', 'نسخة']) + ' من ' + nf(total) + ' سجل'
      : 'عدد الكتب المطابقة: 0 من ' + nf(total) + ' سجل')) + fac;
  const rcOld = document.getElementById('rescount');
  if (rcOld) {
    const rcNew = document.createElement('p');
    rcNew.className = 'rescount';
    rcNew.id = 'rescount';
    rcNew.innerHTML = rcTxt;
    rcOld.replaceWith(rcNew);
  }
  $('more').style.display = (rows.length > shown || (state.mode === 'latest' && !state.browseDone)) ? 'block' : 'none';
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
  const seq = ++state.seq;
  if (!expanded) { state.facet = null; state.q = q; }
  const toks = tokenize(q);
  state.hlToks = toks;
  if (!toks.length) { state.mode = 'latest'; latest(); return; }
  state.mode = 'search';
  if (window.FHLOAD) window.FHLOAD.begin($('list'));
  const N = state.mf.count;
  const keys = new Set();
  for (const t of toks) for (const v of variants(t)) keys.add(keyFor(v, state.split));
  const list = [...keys];
  const shards = await Promise.all(list.map(k => loadJSON(BASE + 'ix/' + shardFile(k) + '.json')));
  if (seq !== state.seq) return;
  const byKey = new Map(list.map((k, i) => [k, shards[i]]));
  const sets = toks.map(t => {
    const set = new Set();
    for (const v of variants(t)) {
      const b = byKey.get(keyFor(v, state.split));
      if (!b) continue;
      if (b[v]) { for (const p of b[v]) set.add(p[0] + ':' + p[1]); continue; }
    }
    return set;
  }).sort((a, b) => a.size - b.size);
  // مطابقة تامة: كل كلمات البحث لازم تكون في السجل — مفيش بادئة ولا «أي كلمة»
  let cur = sets[0] || new Set();
  for (let i = 1; i < sets.length; i++) {
    const next = new Set();
    for (const d of cur) if (sets[i].has(d)) next.add(d);
    cur = next;
    if (!cur.size) break;
  }
  state.matchTotal = cur.size;
  const allRefStrings = [...cur];
  try { const wc = await worksFromRefs(allRefStrings); state.worksTotal = wc.works; } catch (e) { state.worksTotal = null; }
  const pvNow = $('provider').value, lvNow = $('lang').value, tpNow = ($('topic') || {}).value;
  const filtering = !!(pvNow || lvNow || tpNow);
  const allRefs = [...cur].slice(0, filtering ? 2000 : 45).map(d => d.split(':'));
  let filteredCopies = null;
  const finish = (recs) => {
    let rows = recs;
    const pv = $('provider').value, lv = $('lang').value;
    if (pv) rows = rows.filter(r => normProv(r.provider) === pv);
    if (lv) rows = rows.filter(r => normLang(r.language) === lv);
    sortRows(rows);
    rows = titleFirstRows(rows, q);
    if (filtering) filteredCopies = rows.length;
    return groupRows(rows);
  };
  // مسار الفلترة: نحمّل كل المطابقات مرة واحدة، نفلتر، ونحسب الأعداد من المفلتر
  if (filtering) {
    const recsAll = await records(allRefs);
    if (seq !== state.seq) return;
    const grouped = finish(recsAll);
    state.rows = await filterByTopic(grouped);
    state.page = PAGE;
    state.worksTotal = state.rows.length;
    state.matchTotal = filteredCopies;
    render();
    return;
  }
  let recs = await records(allRefs.slice(0, 10));
  if (seq !== state.seq) return;
  let rows = finish(recs);
  if (rows.length) { state.rows = await filterByTopic(rows); state.page = PAGE; render(); }
  if (allRefs.length > 10) {
    const more = await records(allRefs.slice(10));
    if (seq !== state.seq) return;
    if (more.length) { recs = recs.concat(more); rows = finish(recs); }
  }
  if (!rows.length && !expanded && !filtering) {
    await loadFacets();
    const f = detect(q);
    if (f) {
      for (const t of f.terms.slice(0, 8)) {
        state.facet = { label: f.label, terms: [t] };
        await search(t, true);
        if (state.rows.length) return;
      }
      state.facet = null;
    }
  }
  state.rows = await filterByTopic(rows); state.page = PAGE; render();
}

function sortRows(rows) {
  const s = $('sort').value;
  if (s === 'rand') return;
  if (s === 'new') rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (s === 'old') rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (s === 'az') rows.sort((a, b) => String(a.title).localeCompare(String(b.title), 'ar'));
}

async function records(refs) {
  const byShard = new Map();
  for (const [s, i] of refs) {
    if (!byShard.has(s)) byShard.set(s, []);
    byShard.get(s).push(parseInt(i, 10));
  }
  const keys = [...byShard.keys()];
  const loaded = await Promise.all(keys.map(k => loadJSON(BASE + 'meta/' + k + '.json')));
  const map = new Map(keys.map((k, i) => [k, loaded[i] || []]));
  const out = [];
  for (const [s, i] of refs) {
    const arr = map.get(s);
    if (arr && arr[parseInt(i, 10)]) out.push(toObj(arr[parseInt(i, 10)]));
  }
  return out;
}

function shuffled(a, n) {
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c.slice(0, n);
}


// Bundle 3: normalize fragmented language/provider values at display+filter
// time (305 language values -> ~100 ISO codes; archive.org variants merged).
// Data-side normalization in the build is the durable fix (scripts/books_normalize_dedupe.py);
// this keeps the UI correct on current data. 'archive' alone is NOT merged
// into archive.org (ambiguous internal source, 53,047 records — Osama decision).
const LANG_ISO = { ar:'ar', ara:'ar', arabic:'ar', 'العربية':'ar', 'عربي':'ar',
  en:'en', eng:'en', english:'en', fr:'fr', fra:'fr', fre:'fr', french:'fr',
  de:'de', deu:'de', ger:'de', german:'de', es:'es', spa:'es', spanish:'es',
  it:'it', ita:'it', italian:'it', pt:'pt', por:'pt', nl:'nl', dut:'nl',
  tr:'tr', tur:'tr', turkish:'tr', fa:'fa', fas:'fa', per:'fa', persian:'fa',
  ur:'ur', urd:'ur', urdu:'ur', he:'he', heb:'he', hebrew:'he',
  ru:'ru', rus:'ru', russian:'ru', la:'la', lat:'la', latin:'la',
  el:'el', gre:'el', greek:'el', ota:'ota', ottoman:'ota', '':'und', und:'und' };
const LANG_AR = { ar:'العربية', en:'الإنجليزية', fr:'الفرنسية', de:'الألمانية', es:'الإسبانية',
  it:'الإيطالية', pt:'البرتغالية', nl:'الهولندية', tr:'التركية', fa:'الفارسية', ur:'الأردية',
  he:'العبرية', ru:'الروسية', la:'اللاتينية', el:'اليونانية', ota:'العثمانية', und:'غير محددة' };
const normLang = v => { const k = String(v||'').trim().toLowerCase().split(/[;/|]/)[0].trim().split('_')[0];
  return LANG_ISO[k] || k || 'und'; };
const normProv = v => { const s = String(v||'').trim();
  if (/archive\.org|internet archive|أرشيف الإنترنت|ارشيف الانترنت/i.test(s)) return 'archive.org';
  return s; };

async function latest() {
  const tv0 = $('topic') && $('topic').value;
  if (tv0) {
    // فلتر التصنيف: بدل ما ننزّل خريطة المعرّفات كاملة (١٨٫٩ ميجا على الموبايل)،
    // بنقرا ملف التصنيف نفسه — ٢٠–٢٥ كيلو مضغوط — اللي فيه صفوف الكتب بالعنوان والمصدر والرابط.
    let rs = [];
    let topicTotal = 0;
    try {
      const head = await loadJSON('data/isced/' + encodeURIComponent(tv0) + '.json');
      const rows0 = Array.isArray(head) ? head : (head && head.rows) || [];
      topicTotal = (head && head.count && head.count.b) || 0;
      const pv0 = $('provider').value;
      rs = rows0.filter(r => Array.isArray(r) && r[0] === 'b').map(r => fixTitle({
        id: r[1], title: r[2] || '', author: r[4] || '', publisher: r[6] || r[3] || '',
        place: '', date: r[5] || '', language: '', pages: '', subject: '',
        handle: r[7] || '', pdfLo: r[7] || '', pdfHi: r[7] || '',
        provider: r[3] || '', sizes: '', fileKind: ''
      })).filter(r => !pv0 || normProv(r.provider) === pv0);
    } catch (e) { rs = []; }
    const tpEl = $('topic');
    state.mode = 'topic';
    state.topicTotal = topicTotal || rs.length;
    state.topicLabel = tpEl && tpEl.selectedIndex >= 0 ? (tpEl.options[tpEl.selectedIndex].text || tv0) : tv0;
    state.pool = rs; state.poolIdx = 0; state.shardNext = 256;
    state.rows = rs.slice(0, 20); state.poolIdx = state.rows.length;
    state.page = Math.max(PAGE, state.rows.length); render(); return;
  }
  const pv = $('provider').value, lv = $('lang').value;
  state.mode = 'latest';   // رجعنا من فلتر التصنيف: العدّاد يرجع لصيغة «عرض عشوائي»
  // «المزيد»: نحتفظ بمخزون كامل (مانيفست + شاردات) ونعرض ٢٠ في المرة
  const latestArr = arrOf(state.mf.latest);
  const allRaw = shuffled(latestArr, latestArr.length).map(r => ({
    id: r[0], title: r[1], author: r[2], date: r[3] || '', language: r[4] || '',
    pages: r[5] || '', hasPdf: r[6] || 0, provider: r[7] || '', shard: r[8]
  }));
  // التصفح العشوائي ما يعرضش سجلات عنوانها تالف (لو كلهم كده نعرضهم عشان الصفحة ما تفضاش)
  const cleanPool = allRaw.filter(r => !isJunkTitle(r.title));
  const all = cleanPool.length ? cleanPool : allRaw;
  state.pool = (pv || lv) ? all.filter(r => (!pv || normProv(r.provider) === pv) && (!lv || normLang(r.language) === lv)) : all;
  state.poolIdx = 0; state.shardNext = 0;
  let rows = state.pool.slice(0, 20); state.poolIdx = rows.length;
  state.rows = await filterByTopic(rows); state.page = Math.max(PAGE, state.rows.length); render();
}

// المانيفست ممكن ييجي أزواج [اسم، عدد] أو كائن {اسم: عدد} أو رقم — بنقبل الحالات كلها ومانكسرش الصفحة
function pairsOf(v) {
  if (Array.isArray(v)) return v.filter(x => Array.isArray(x) && x.length >= 2);
  if (v && typeof v === 'object') return Object.entries(v);
  return [];
}
const arrOf = v => (Array.isArray(v) ? v : []);

async function init() {
  state.mf = await loadJSON(BASE + 'manifest.json');
  // محاولة تانية: أثناء نشر الصفحات المانيفست بيرجع 404/503 لحظي، ومن غير المحاولة دي الصفحة تفضل فاضية
  if (!state.mf) { await new Promise(r => setTimeout(r, 1500)); state.mf = await loadJSON(BASE + 'manifest.json', 'r' + Date.now()); }
  if (!state.mf) { $('rescount').textContent = 'تعذر تحميل بيانات الكتب.'; return; }
  // مصدر واحد للأرقام: data/stats.json (زي الرئيسية وcounts.js) — المانيفست احتياطي
  try { state.stats = await loadJSON('data/stats.json'); } catch (e) { state.stats = null; }
  // معلومات تقسيم الشظايا في manifest فهرس البحث (ix/manifest.json) مش في manifest الكتب
  const mfSplit = arrOf(state.mf.split);
  if (!mfSplit.length) {
    try {
      const ixmf = await loadJSON(BASE + 'ix/manifest.json');
      state.split = ixmf && arrOf(ixmf.split).length ? arrOf(ixmf.split) : mfSplit;
    } catch (e) { state.split = mfSplit; }
  } else state.split = mfSplit;
  // Grouped options: one entry per normalized provider / ISO language, counts summed.
  const groupPairs = (pairs, norm) => { const m = new Map();
    for (const [name, n] of pairs) { const k = norm(name); m.set(k, (m.get(k) || 0) + (Number(n) || 0)); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  for (const [name, n] of groupPairs(pairsOf(state.mf.providers), normProv)) {
    const o = document.createElement('option'); o.value = name; o.textContent = name + ' (' + n.toLocaleString('en-US') + ')';
    $('provider').appendChild(o);
  }
  for (const [code, n] of groupPairs(pairsOf(state.mf.languages), normLang)) {
    const o = document.createElement('option'); o.value = code;
    o.textContent = (LANG_AR[code] || code) + ' (' + n.toLocaleString('en-US') + ')';
    $('lang').appendChild(o);
  }
  fillTopics();
  const U = new URLSearchParams(location.search);
  if (U.get('q')) $('q').value = U.get('q');
  if (U.get('isced') && /^\d{2,4}$/.test(U.get('isced'))) {
    const tp = $('topic'), v = U.get('isced');
    if (tp && ![...tp.options].some(o => o.value === v)) { const o = document.createElement('option'); o.value = v; o.textContent = 'تخصص ' + v; tp.appendChild(o); }
    if (tp) tp.value = v;
  }
  if (U.get('provider')) $('provider').value = U.get('provider');
  if (U.get('q')) await search($('q').value); else latest();
}


/* ---------- فلتر التخصص (ISCED-F 2013) ---------- */
let BISCED = null, BMAP = null, bTopicsReady = false;

async function fillTopics() {
  const tp = $('topic');
  if (!tp || bTopicsReady) return;
  bTopicsReady = true;
  try {
    BISCED = await loadJSON('data/isced.json');
    const b = (BISCED && BISCED.taxonomy && BISCED.taxonomy.broad) || {};
    for (const code of Object.keys(b)) {
      const o = document.createElement('option');
      o.value = code; o.textContent = code + ' ' + b[code];
      tp.appendChild(o);
    }
    tp.title = 'تصنيف ISCED-F 2013';
  } catch (e) { /* الفلتر يفضل معطّل والبحث يكمل */ }
}

async function filterByTopic(rows) {
  const tp = $('topic');
  const t = tp && tp.value;
  if (!t) return rows;
  if (!BMAP) { try { BMAP = await loadJSON('data/isced/bmap.json'); } catch (e) { BMAP = {}; } }
  if (!BMAP) return rows;
  return rows.filter(r => { const c = BMAP[r.id]; return c && String(c).startsWith(t); });
}

let timer = null;
document.addEventListener('submit', e => {
  const q = document.getElementById('q');
  if (!q || !e.target.contains(q)) return;
  e.preventDefault();
  state.strict = true; state.relax = ''; state.page = PAGE;
  q.value.trim() ? search(q.value) : latest();
});
// تغيير أي فلتر يعيد النتائج فورًا بدل ما يستنى ضغط «ابحث»
['provider','lang','topic','sort'].forEach(id => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('change', () => {
    const q = $('q');
    state.page = PAGE;
    if (q && q.value.trim()) { state.strict = true; search(q.value); } else latest();
  });
});
$('more').addEventListener('click', async () => {
  if (state.mode !== 'latest' || !state.pool) { state.page += PAGE; render(); return; }
  const btn = $('more'); btn.disabled = true;
  let take = state.pool.slice(state.poolIdx, state.poolIdx + 20);
  while (!take.length && state.shardNext < 256) {
    const k = state.shardNext.toString(16).padStart(2, '0'); state.shardNext++;
    try {
      const arr = await loadJSON(BASE + 'meta/' + k + '.json');
      if (Array.isArray(arr) && arr.length) {
        const seen = new Set(state.rows.map(r => r.id));
        const add = arr.map(toObj).filter(o => !seen.has(o.id));
        if (add.length) { state.pool = state.pool.concat(add); state.poolIdx = state.pool.length - add.length; take = state.pool.slice(state.poolIdx, state.poolIdx + 20); }
      }
    } catch (e) { /* شارد ناقص: نكمل اللي بعده */ }
  }
  btn.disabled = false;
  if (!take.length) {
    state.browseDone = true;
    btn.style.display = 'none';
    if (!document.getElementById('browse-end')) { const p = document.createElement('p'); p.id = 'browse-end'; p.className = 'rescount'; p.textContent = 'دي كل السجلات.'; btn.parentNode.insertBefore(p, btn.nextSibling); }
    return;
  }
  state.poolIdx += take.length;
  state.rows = state.rows.concat(take);
  state.page = state.rows.length;
  render();
});
$('reset').addEventListener('click', () => {
  $('q').value = ''; $('provider').value = ''; $('lang').value = ''; $('sort').value = 'new';
  state.page = PAGE; latest();
});
document.addEventListener('click', async e => {
  const rd = e.target.closest('button[data-read]');
  if (rd) {
    const rec = await window.__bookById(rd.getAttribute('data-read'));
    if (rec && (rec.pdfLo || rec.pdfHi)) window.open(rec.pdfLo || rec.pdfHi, '_blank', 'noopener');
    return;
  }
  const btn = e.target.closest('button[data-bk]');
  if (!btn) return;
  const rec = await window.__bookById(btn.getAttribute('data-bk'));
  if (!rec) return;
  const { downloadRecordPdf } = await import('./pdfimg.js?v=9c589e3f8a');
  await downloadRecordPdf(rec, '');
});
if (!new URLSearchParams(location.search).get('isced')) init();
