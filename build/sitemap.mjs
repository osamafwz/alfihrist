// sitemap index + child sitemaps per section (≤50,000 URLs each).
// يقرأ نفس ملفات البيانات التي يقرأها الموقع، فلا رقم ولا رابط يُؤلَّف.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const ROOT = process.cwd();
const BASE = 'https://osamafwz.github.io/alfihrist';
const MAX = 50000;
const TODAY = new Date().toISOString().slice(0, 10);

function readJSON(p) {
  if (p.endsWith('.gz')) {
    if (fs.existsSync(p)) return JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'));
    return null;
  }
  if (fs.existsSync(p + '.gz')) return JSON.parse(zlib.gunzipSync(fs.readFileSync(p + '.gz')).toString('utf8'));
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  return null;
}
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const q = v => encodeURIComponent(v);

/* ---------- collect ---------- */
// الرسائل العلمية: مفاتيح شرائح data/rec = معرّفات السجلات
const recDir = path.join(ROOT, 'data', 'rec');
const thesisIds = [];
for (const f of fs.readdirSync(recDir).sort()) {
  const j = readJSON(path.join(recDir, f));
  if (j) thesisIds.push(...Object.keys(j));
}

// الكتب: مفاتيح idmap
const bookMap = readJSON(path.join(ROOT, 'data', 'books', 'idmap.json')) || {};
const bookIds = Object.keys(bookMap);

// المقالات: العمود الأول في شرائح الميتا = الـDOI
const artDir = path.join(ROOT, 'data', 'art', 'meta');
const dois = [];
const journalNames = new Set();
// الشظايا موجودة مرتين (.json و.json.gz) — نقرا نسخة واحدة بس لكل شظية، وإلا كل مقال يتكرر مرتين
const artFiles = (() => {
  const names = fs.readdirSync(artDir);
  const stems = new Set(names.filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)));
  return names.filter(n => n.endsWith('.json') || (n.endsWith('.json.gz') && !stems.has(n.slice(0, -8)))).sort();
})();
const seenDoi = new Set();
for (const f of artFiles) {
  const arr = readJSON(path.join(artDir, f));
  if (Array.isArray(arr)) for (const r of arr) if (r && r[0] && !seenDoi.has(String(r[0]))) { const d = String(r[0]); seenDoi.add(d); dois.push(d); if (r[3]) journalNames.add(String(r[3])); }
}
const artMf = readJSON(path.join(ROOT, 'data', 'art', 'manifest.json')) || {};
const bookMf = readJSON(path.join(ROOT, 'data', 'books', 'manifest.json')) || {};

// صفحات ثابتة + أقسام
const staticPages = [
  ['', '1.0'], ['theses.html', '0.9'], ['articles.html', '0.9'], ['books.html', '0.9'],
  ['magazines.html', '0.9'], ['patents.html', '0.8'], ['topics.html', '0.9'],
  ['universities.html', '0.9'], ['topics-articles.html', '0.7'], ['about.html', '0.5'],
  ['contact.html', '0.5'],
].filter(([p]) => !p || fs.existsSync(path.join(ROOT, p)));
const dirPages = [];
for (const d of ['isced']) {
  const dir = path.join(ROOT, d);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.html')) dirPages.push([`${d}/${f}`, '0.6']);
}

/* ---------- write ---------- */
for (const f of fs.readdirSync(ROOT)) {
  if (/^sitemap-.*\.xml$/.test(f) && !/^sitemap-records/.test(f)) fs.rmSync(path.join(ROOT, f));
}

const children = [];
function writeSet(prefix, entries, lastmod, priority) {
  const total = entries.length;
  const files = Math.max(1, Math.ceil(total / MAX));
  for (let i = 0; i < files; i++) {
    const slice = entries.slice(i * MAX, (i + 1) * MAX);
    const name = files === 1 ? `${prefix}.xml` : `${prefix}-${i + 1}.xml`;
    let out = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
    for (const e of slice) {
      const loc = typeof e === 'string' ? e : e[0];
      const pr = typeof e === 'string' ? priority : (e[1] || priority);
      out += `<url><loc>${xmlEsc(loc)}</loc><lastmod>${lastmod}</lastmod><priority>${pr}</priority></url>\n`;
    }
    out += '</urlset>\n';
    fs.writeFileSync(path.join(ROOT, name), out);
    children.push([name, slice.length]);
  }
  return { prefix, total, files };
}

const pagesEntries = staticPages.map(([p, pr]) => [p ? `${BASE}/${encodeURI(p)}` : `${BASE}/`, pr])
  .concat(dirPages.map(([p, pr]) => [`${BASE}/${encodeURI(p)}`, pr]));
const thesisEntries = thesisIds.map(id => `${BASE}/thesis.html?id=${q(id)}`);
const articleEntries = dois.map(d => `${BASE}/article.html?doi=${q(d)}`);
const bookEntries = bookIds.map(id => `${BASE}/book.html?id=${q(id)}`);
// البراءات: الملف JSONL (سطر لكل سجل) — أول حقل هو المعرّف
const patentIds = (() => {
  const dir = path.join(ROOT, 'data', 'master', 'patents');
  const ids = [];
  if (!fs.existsSync(dir)) return ids;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!/\.jsonl(\.gz)?$/.test(f)) continue;
    let raw = fs.readFileSync(path.join(dir, f));
    if (f.endsWith('.gz')) { try { raw = zlib.gunzipSync(raw); } catch { continue; } }
    for (const line of raw.toString('utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); const id = Array.isArray(r) ? r[0] : (r && r.id); if (id) ids.push(String(id)); } catch {}
    }
  }
  return ids;
})();
const patentEntries = patentIds.map(id => `${BASE}/patent.html?id=${q(id)}`);
// المجلات من القائمة المدموجة نفسها اللي الصفحة بتقراها — عشان العدد يطابق بالحرف
const journalEntries = (() => {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'art', 'journals.json'), 'utf8'));
    if (Array.isArray(rows) && rows.length) return rows.map(r => `${BASE}/articles.html?journal=${q(r[0])}`);
  } catch {}
  return [...journalNames].sort().map(name => `${BASE}/articles.html?journal=${q(name)}`);
})();

const s1 = writeSet('sitemap-pages', pagesEntries, TODAY, '0.6');
const s2 = writeSet('sitemap-theses', thesisEntries, TODAY, '0.7');
const s3 = writeSet('sitemap-articles', articleEntries, artMf.updated || TODAY, '0.6');
const s4 = writeSet('sitemap-books', bookEntries, bookMf.updated || TODAY, '0.7');
const s5 = writeSet('sitemap-journals', journalEntries, artMf.updated || TODAY, '0.5');
const s6 = writeSet('sitemap-patents', patentEntries, TODAY, '0.6');
// خريطة صفحات السجلات الثابتة (بتتولد في build/records-static.mjs)
try {
  const rp = path.join(ROOT, 'sitemap-records-1.xml');
  if (fs.existsSync(rp)) {
    const n = (fs.readFileSync(rp, 'utf8').match(/<url>/g) || []).length;
    if (n) children.push(['sitemap-records-1.xml', n]);
  }
} catch (e) { console.error('records sitemap: ' + e.message); }

let idx = '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
for (const [name, n] of children) {
  const lastmod = name.startsWith('sitemap-theses') ? TODAY
    : name.startsWith('sitemap-articles') || name.startsWith('sitemap-journals') ? (artMf.updated || TODAY)
      : name.startsWith('sitemap-books') ? (bookMf.updated || TODAY) : TODAY;
  idx += `<sitemap><loc>${BASE}/${name}</loc><lastmod>${lastmod}</lastmod></sitemap>\n`;
}
idx += '</sitemapindex>\n';
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), idx);

console.log(JSON.stringify({
  sitemapFiles: children.length,
  total: children.reduce((a, b) => a + b[1], 0),
  pages: s1, theses: s2, articles: s3, books: s4, journals: s5,
  files: children,
}, null, 1));
