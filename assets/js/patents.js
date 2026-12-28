// البراءات: قائمة + بحث على فهرس data/patents
import { tokenize, variants, keyFor, shardFile } from './text.js?v=9c589e3f8a';
import { loadJSON } from './gz.js';
import './patentdata.js';
import { showZeroHint, clearHint, renderTypeBar } from './xfam.js?v=9c589e3f8a';
import { patentCard } from './rcard.js?v=9c589e3f8a';
import { srcChip } from './srcbox.js';

const BASE = 'data/patents/';
let PAGE = 30;
document.addEventListener('site-ready', () => { const n = +(window.SITE && window.SITE.limits && window.SITE.limits.cards_per_page || 0); if (n > 0 && n !== PAGE) { PAGE = n; state.page = n; if (state.rows && state.rows.length) render(); } });
const $ = id => document.getElementById(id);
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
const nf = n => Number(n || 0).toLocaleString('en-US');
const FIELDS = ['id', 'title', 'inventors', 'assignee', 'pubdate', 'priority', 'filing', 'language', 'abstract', 'ipc', 'url', 'pdf', 'source', 'country', 'doc_url', 'doc_pages'];
const state = { mf: null, split: [], rows: [], page: PAGE, mode: 'latest', seq: 0, facet: null, q: '', relax: '' };
const toObj = a => { const o = {}; FIELDS.forEach((f, i) => { o[f] = a[i] === undefined ? '' : a[i]; }); return o; };

const espacenetOf = id => {
  const m = /^EG0*(\d+)[A-Z]\d?$/.exec(String(id || '').toUpperCase());
  return m ? 'https://worldwide.espacenet.com/patent/search?q=pn%3DEG' + m[1] + 'A' : '';
};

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
  const esp = espacenetOf(b.id);
  const pdfBtn = esp
    ? '<a class="mb" href="' + esc(esp) + '" target="_blank" rel="noopener">الوثيقة على Espacenet</a>'
    : '';
  const docBtn = b.doc_url
    ? '<a class="mb" href="' + esc(b.doc_url) + '" target="_blank" rel="noopener">الوثيقة من المصدر</a>'
    : '';
  const srcBtn = b.url
    ? '<a class="mb" href="' + esc(b.url) + '" target="_blank" rel="noopener">صفحة البراءة</a>' : '';
  return patentCard([b.id, b.title || b.id, b.inventors || '', b.assignee || '', b.pubdate || '',
    b.priority || '', b.filing || '', b.language || '', b.abstract || '', b.ipc || '', b.url || '',
    b.pdf || '', b.source || '', b.country || ''], { btns: pdfBtn + docBtn + srcBtn, docUrl: b.doc_url || '' });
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
  if (rows.length || !qv) clearHint(); else showZeroHint(qv, 'patents');
  renderTypeBar(qv, 'patents');
  $('list').innerHTML = rows.slice(0, shown).map(card).join('') || emptyMsg('جرّب كلمة أقصر.');
  revealFilters(rows.length > 0);
  const total = state.mf ? state.mf.count : 0;
  const fac = state.facet ? '<div class="facet-note">لا توجد نتائج حرفية — هذه براءات مرتبطة بـ«' + esc(state.facet.label) + '»: ' + esc(state.facet.terms.join(' · ')) + '</div>' : '';
  $('rescount').innerHTML = (state.mode === 'latest'
    ? 'أحدث ' + rows.length + ' براءة من إجمالي ' + nf(total) + ' براءة'
    : 'عدد البراءات المطابقة: ' + nf(rows.length) + ' من ' + nf(total)) + fac;
  $('more').style.display = rows.length > shown ? 'block' : 'none';
}

async function records(refs) {
  const byShard = new Map();
  for (const [s, i] of refs) {
    if (!byShard.has(s)) byShard.set(s, []);
    byShard.get(s).push(parseInt(i, 10));
  }
  const keys = [...byShard.keys()];
  const loaded = await Promise.all(keys.map(k => loadJSON(BASE + 'meta/' + k + '.json')));
  const out = [];
  keys.forEach((k, n) => { const d = loaded[n] || []; for (const i of byShard.get(k)) if (d[i]) out.push(toObj(d[i])); });
  return out;
}

function sortRows(rows) {
  const s = $('sort').value;
  if (s === 'new') rows.sort((a, b) => String(b.pubdate).localeCompare(String(a.pubdate)));
  if (s === 'old') rows.sort((a, b) => String(a.pubdate).localeCompare(String(b.pubdate)));
  if (s === 'az') rows.sort((a, b) => String(a.title).localeCompare(String(b.title), 'ar'));
}


// Bundle 3: subject filter by IPC section (field r[9], e.g. 'A61K 31/43').
// 38/120 in latest sample carry IPC; full coverage must be measured in build
// and published as manifest.ipcSections. Records without IPC stay visible
// under «كل الموضوعات» only — never guessed into a section.
const IPC_AR = { A:'الاحتياجات الإنسانية', B:'العمليات والنقل', C:'الكيمياء والتعدين',
  D:'المنسوجات والورق', E:'الإنشاءات الثابتة', F:'الهندسة الميكانيكية والإضاءة والتدفئة',
  G:'الفيزياء', H:'الكهرباء' };
const ipcSection = b => { const m = /^([A-H])/.exec(String(b.ipc || '').trim().toUpperCase());
  return m ? m[1] : ''; };
const subjectVal = () => { const e = $('subject'); return e ? e.value : ''; };

async function latest() {
  state.mode = 'latest';
  const pool = (state.mf && state.mf.latest) || [];
  let rows = pool.map(r => (Array.isArray(r) ? toObj(r) : r));
  const pv = $('provider').value, lv = $('lang').value, sv = subjectVal();
  if (pv) rows = rows.filter(r => r.assignee === pv);
  if (lv) rows = rows.filter(r => r.language === lv);
  if (sv) rows = rows.filter(r => ipcSection(r) === sv);
  sortRows(rows);
  state.rows = titleFirstRows(rows, q); state.page = PAGE; render();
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

async function search(q) {
  const seq = ++state.seq;
  state.facet = null; state.q = q;
  const toks = tokenize(q);
  if (!toks.length) { await latest(); return; }
  state.mode = 'search';
  if (window.FHLOAD) window.FHLOAD.begin($('list'));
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
  // لو فيه فلتر نشط: الفلترة على مستوى الـrefs قبل التحميل، وسقف أعلى للتحميل
  const filtering = !!($('provider').value || $('lang').value || subjectVal());
  const refs = [...cur].slice(0, filtering ? 3000 : 300).map(d => d.split(':'));
  const recs = await records(refs);
  if (seq !== state.seq) return;
  let rows = recs;
  const pv = $('provider').value, lv = $('lang').value, sv = subjectVal();
  if (pv) rows = rows.filter(r => r.assignee === pv);
  if (lv) rows = rows.filter(r => r.language === lv);
  if (sv) rows = rows.filter(r => ipcSection(r) === sv);
  sortRows(rows);
  state.rows = titleFirstRows(rows, q); state.page = PAGE; render();
}

async function init() {
  state.mf = await loadJSON(BASE + 'manifest.json');
  if (!state.mf) return;
  state.split = state.mf.split || [];
  // Bundle 3: standard index-manifest path data/patents/ix/manifest.json
  // (books/articles already have ix/manifest.json; patents did not).
  if (!state.split.length) {
    try { const ixmf = await loadJSON(BASE + 'ix/manifest.json');
      if (ixmf && Array.isArray(ixmf.split)) state.split = ixmf.split; } catch (e) {}
  }
  const subj = $('subject');
  if (subj) for (const [code, label] of Object.entries(IPC_AR)) {
    const o = document.createElement('option'); o.value = code;
    const n = state.mf.ipcSections && state.mf.ipcSections[code];
    o.textContent = label + ' (' + code + (n ? ' · ' + Number(n).toLocaleString('en-US') : '') + ')';
    subj.appendChild(o);
  }
  const counts = {};
  for (const r of (state.mf.latest || [])) {
    const o = Array.isArray(r) ? toObj(r) : r;
    if (o.assignee) counts[o.assignee] = (counts[o.assignee] || 0) + 1;
  }
  for (const [name, n] of Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 40)) {
    const o = document.createElement('option'); o.value = name; o.textContent = name;
    $('provider').appendChild(o);
  }
  for (const l of (state.mf.languages || [])) {
    const o = document.createElement('option'); o.value = l; o.textContent = l;
    $('lang').appendChild(o);
  }
  const U = new URLSearchParams(location.search);
  if (U.get('q')) $('q').value = U.get('q');
  if (U.get('q')) await search($('q').value); else await latest();
}

let timer = null;
// البحث بيبدأ بـ«ابحث» بس — الفورم كان onsubmit="return false" ومفيهوش أي مستمع
const pform = document.getElementById('search-form') || document.getElementById('f');
if (pform) pform.addEventListener('submit', e => {
  e.preventDefault();
  state.page = PAGE;
  state.relax = '';
  const qv = $('q').value.trim();
  qv ? search(qv) : latest();
});
// تغيير أي فلتر يعيد النتائج فورًا
['provider','lang','sort','subject'].forEach(id => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('change', () => {
    state.page = PAGE;
    state.relax = '';
    const qv = $('q').value.trim();
    qv ? search(qv) : latest();
  });
});
$('more').addEventListener('click', () => { state.page += PAGE; render(); });
$('reset').addEventListener('click', () => { $('q').value = ''; $('provider').value = ''; $('lang').value = ''; $('sort').value = 'new'; state.page = PAGE; latest(); });
init();
