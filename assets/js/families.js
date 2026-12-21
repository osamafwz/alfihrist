// One search box on the homepage -> results grouped by family with counts.
// Theses numbers come from search.js (it owns the theses index and knows the
// final filtered count); articles and magazines are counted here.
import { norm, tokenize, variants, keyFor, shardFile } from './text.js?v=18f1d0379e';
import { loadJSON } from './gz.js';
import { loadFacets, detect, noteFor } from './facets.js';

const ART = 'data/art/';
const cache = new Map();
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n || 0).toLocaleString('en-US');
const $ = id => document.getElementById(id);

let mf = null, journals = null, books = null, bookIx = null, split = [], ptIx = null;
const last = { q: '', theses: null, phd: null, ma: null, articles: null, magazines: null, books: null, patents: null };

function paint() {
  const el = $('families');
  if (!el) return;
  // على الرئيسية الكروت بتيجي من xfam (#fam-cards) — الصف ده بتاع صفحات العائلات
  if (document.getElementById('picks')) { el.hidden = true; el.innerHTML = ''; return; }
  const q = last.q;
  if (!q) { el.hidden = true; el.innerHTML = ''; return; }
  const enc = encodeURIComponent(q);
  const theses = last.theses;
  const sub = (last.phd === null || last.ma === null) ? '' :
    '<small>منها دكتوراه ' + nf(last.phd) + ' · ماجستير ' + nf(last.ma) + '</small>';
  const rows = [
    ['مقالات وأبحاث', last.articles, 'articles.html?q=' + enc, ''],
    ['رسائل جامعية', theses, 'theses.html?q=' + enc, sub],
    ['كتب', last.books, 'books.html?q=' + enc, ''],
    ['المجلات', last.magazines, 'magazines.html?q=' + enc, ''],
    ['البراءات', last.patents, 'patents.html?q=' + enc, '']
  ];
  el.innerHTML = rows.map(([label, n, href, extra]) => {
    const inner = '<b>' + label + '</b>' + extra + '<span>' + (n === null || n === undefined ? '…' : nf(n)) + '</span>';
    return href
      ? '<a class="fam' + (n ? '' : ' off') + '" href="' + href + '">' + inner + '</a>'
      : '<div class="fam off">' + inner + '</div>';
  }).join('');
  el.hidden = false;
}

// search.js calls this with the final, filtered theses count.
window.__famSetTheses = t => {
  if (!t || !t.q) return;
  last.q = t.q; last.theses = t.total; last.phd = t.phd; last.ma = t.ma;
  paint();
};

async function articleCount(toks, mode = 'all') {
  if (!toks.length) return 0;
  if (!mf) { mf = await loadJSON(ART + 'ix/manifest.json'); split = (mf && mf.split) || []; }
  if (!mf) return 0;
  const keyOf = v => keyFor(v, split);
  const keys = [...new Set(toks.flatMap(t => variants(t).map(keyOf)))];
  const shards = await Promise.all(keys.map(k => loadJSON(ART + 'ix/' + shardFile(k) + '.json')));
  const byKey = new Map(keys.map((k, i) => [k, shards[i]]));
  const sets = toks.map(t => {
    const set = new Set();
    for (const v of variants(t)) {
      const b = byKey.get(keyOf(v));
      if (!b) continue;
      if (b[v]) { for (const p of b[v]) set.add(p[0] + ':' + p[1]); continue; }
      for (const tk in b) if (tk.startsWith(v)) for (const p of b[tk]) set.add(p[0] + ':' + p[1]);
    }
    return set;
  }).sort((a, b) => a.size - b.size);
  if (mode === 'any') {
    const u = new Set();
    for (const s of sets) for (const d of s) u.add(d);
    return u.size;
  }
  let cur = sets[0] || new Set();
  for (let i = 1; i < sets.length; i++) {
    const next = new Set();
    for (const d of cur) if (sets[i].has(d)) next.add(d);
    cur = next;
    if (!cur.size) break;
  }
  return cur.size;
}

async function bookCount(toks, mode = 'all') {
  if (!books) books = await loadJSON('data/books/manifest.json');
  if (!books || !toks.length) return 0;
  if (!bookIx) { bookIx = await loadJSON('data/books/ix/manifest.json'); }
  const keyOf = v => keyFor(v, (bookIx && bookIx.split) || []);
  const keys = [...new Set(toks.flatMap(t => variants(t).map(keyOf)))];
  const shards = await Promise.all(keys.map(k => loadJSON('data/books/ix/' + shardFile(k) + '.json')));
  const byKey = new Map(keys.map((k, i) => [k, shards[i]]));
  const sets = toks.map(t => {
    const set = new Set();
    for (const v of variants(t)) {
      const b = byKey.get(keyOf(v));
      if (!b) continue;
      if (b[v]) { for (const p of b[v]) set.add(p[0] + ':' + p[1]); continue; }
      for (const tk in b) if (tk.startsWith(v)) for (const p of b[tk]) set.add(p[0] + ':' + p[1]);
    }
    return set;
  }).sort((a, b) => a.size - b.size);
  if (mode === 'any') {
    const u = new Set();
    for (const s of sets) for (const d of s) u.add(d);
    return u.size;
  }
  let cur = sets[0] || new Set();
  for (let i = 1; i < sets.length; i++) {
    const next = new Set();
    for (const d of cur) if (sets[i].has(d)) next.add(d);
    cur = next;
    if (!cur.size) break;
  }
  return cur.size;
}

async function patentCount(toks) {
  if (!toks.length) return 0;
  if (!ptIx) ptIx = await loadJSON('data/patents/manifest.json');
  if (!ptIx) return 0;
  const keyOf = v => keyFor(v, (ptIx && ptIx.split) || []);
  const keys = [...new Set(toks.flatMap(t => variants(t).map(keyOf)))];
  const shards = await Promise.all(keys.map(k => loadJSON('data/patents/ix/' + shardFile(k) + '.json')));
  const byKey = new Map(keys.map((k, i) => [k, shards[i]]));
  const sets = toks.map(t => {
    const set = new Set();
    for (const v of variants(t)) {
      const b = byKey.get(keyOf(v));
      if (!b) continue;
      if (b[v]) { for (const p of b[v]) set.add(p[0] + ':' + p[1]); continue; }
      for (const tk in b) if (tk.startsWith(v)) for (const p of b[tk]) set.add(p[0] + ':' + p[1]);
    }
    return set;
  }).sort((a, b) => a.size - b.size);
  let cur = sets[0] || new Set();
  for (let i = 1; i < sets.length; i++) {
    const next = new Set();
    for (const d of cur) if (sets[i].has(d)) next.add(d);
    cur = next;
    if (!cur.size) break;
  }
  return cur.size;
}

async function magazineCount(toks) {
  if (!journals) journals = await loadJSON(ART + 'journals.json');
  if (!journals || !toks.length) return 0;
  let n = 0;
  for (const [name] of journals) {
    const nn = norm(name);
    if (toks.every(t => variants(t).some(v => nn.includes(v)))) n++;
  }
  return n;
}

let seq = 0, timer = null;
async function update() {
  const input = $('q');
  const q = (input && input.value || '').trim();
  const toks = tokenize(q);
  last.q = q;
  if (!q) { last.theses = last.phd = last.ma = last.articles = last.magazines = last.books = null; paint(); return; }
  const my = ++seq;
  last.articles = null; last.magazines = null; last.books = null;
  if (!window.__thesCounts || window.__thesCounts.q !== q) { last.theses = null; last.phd = null; last.ma = null; }
  paint();
  let [a, m, bk] = await Promise.all([articleCount(toks), magazineCount(toks), bookCount(toks)]);
  if (my !== seq) return;
  // لو مفيش نتايج حرفية، نوسّع البحث على التخصص/الجامعة في نفس اللحظة
  let facet = null, used = null;
  if (!a && !bk && !m) {
    await loadFacets();
    facet = detect(q);
    if (facet) {
      used = facet.terms.slice(0, 8);
      const [a2, b2] = await Promise.all([articleCount(used, 'any'), bookCount(used, 'any')]);
      if (my !== seq) return;
      if (a2 || b2) { a = a2; bk = b2; }
    }
  }
  last.articles = a; last.magazines = m; last.books = bk; last.patents = 0;
  paint();
  paintFacetNote(facet && (a || bk) ? facet : null, used);
}

function paintFacetNote(facet, terms) {
  const el = $('families');
  if (!el) return;
  let n = document.getElementById('fam-note');
  if (!n) { n = document.createElement('p'); n.id = 'fam-note'; n.className = 'fam-note'; el.after(n); }
  if (!facet) { n.hidden = true; n.textContent = ''; return; }
  n.hidden = false;
  n.textContent = noteFor(facet, terms);
}

const input = $('q');
const params = new URLSearchParams(location.search);
if (params.get('q') && input) { input.value = params.get('q'); update(); }
document.addEventListener('thes-counts', () => {
  const t = window.__thesCounts;
  if (t && t.q && t.q === last.q) { last.theses = t.total; last.phd = t.phd; last.ma = t.ma; paint(); }
});

// بعد أي بحث، ننزّل الصفحة على صف العائلات عشان يبان تحت خانة البحث.
function reveal() {
  const el = $('families');
  if (!el || el.hidden) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 96;
  if (top > window.scrollY + 8) window.scrollTo({ top, behavior: 'auto' });
}
const form = $('search-form');
if (form) form.addEventListener('submit', () => { update(); setTimeout(reveal, 420); });
const clr = $('clear');
if (clr) clr.addEventListener('click', () => setTimeout(() => window.scrollTo({ top: 0, behavior: 'auto' }), 60));
if (params.get('q')) { setTimeout(reveal, 500); setTimeout(reveal, 1400); }
