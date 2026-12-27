import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

// صفحات HTML ثابتة لأهم ٥٠٠٠ سجل — لجوجل (بدون JS). نفس شكل الموقع ونفس CSS.
const ROOT = '/downloads/alfihrist2';
const BASE = 'https://osamafwz.github.io/alfihrist';
const OUT = path.join(ROOT, 'rec');
const PER = { books: 8000, theses: 9000, articles: 2500, patents: 500 };

const readJSON = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const readGzJSON = p => { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8')); } catch { return null; } };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const trim = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/[\s،,.:;]+$/, '') + '…'; };
const num = n => Number(n || 0).toLocaleString('en-US');
const USED = new Set();
const fname = id => {
  let base = String(id).replace(/[/\\?#%&+]/g, '.').replace(/\s+/g, '_');
  let f = base + '.html', i = 2;
  while (USED.has(f)) f = `${base}-${i++}.html`;
  USED.add(f);
  return f;
};
const JUNK = /^(?:https?:\/\/|www\.)|^(?:للتحميل|اضغط|تحميل|غير\s*محدد|غير\s*معروف|بدون\s*عنوان|untitled|document|pdf|file|download|click\s*here)$/i;
const goodTitle = t => {
  const s = String(t || '').trim();
  if (s.length < 12) return false;
  if (JUNK.test(s)) return false;
  if (/^[^\s]+\.[a-z]{2,4}(\/|$)/i.test(s)) return false;   // نطاق/رابط
  return (s.match(/[\u0600-\u06FFA-Za-z]/g) || []).length >= 8;
};

const ASSET_V = (() => {
  const files = [];
  for (const d of ['assets/css', 'assets/js']) {
    try { for (const f of fs.readdirSync(path.join(ROOT, d)).sort()) if (/\.(css|js)$/.test(f)) files.push(path.join(d, f)); } catch {}
  }
  const h = crypto.createHash('sha1');
  for (const f of files) h.update(Buffer.from(fs.readFileSync(path.join(ROOT, f)).toString('utf8').replace(/\?v=[0-9a-z]+/g, ''), 'utf8'));
  return h.digest('hex').slice(0, 10);
})();

const NAV = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/partials/nav.json'), 'utf8'));
const SHARE = fs.readFileSync(path.join(ROOT, 'build/partials/share.html'), 'utf8').trim();
const STATS = readJSON(path.join(ROOT, 'data/stats.json')) || {};
const COUNT = Number(STATS.grand_total || readJSON(path.join(ROOT, 'data/grand_total.json'))?.total || STATS.total || 0).toLocaleString('en-US');
const UPDATED = String(STATS.updated || STATS.built || new Date().toISOString().slice(0, 10)).slice(0, 10);
const REL = '../';
const navLinks = NAV.map(([h, l, cls, sh]) => `<a href="${REL}${h}"${cls ? ` class="${cls}"` : ''}>${sh ? `<span class="lbl-long">${l}</span><span class="lbl-short">${sh}</span>` : l}</a>`).join('<span class="nav-sep" aria-hidden="true"></span>');
const HEADER = fs.readFileSync(path.join(ROOT, 'build/partials/header.html'), 'utf8').trim()
  .replace(/\{\{REL\}\}/g, REL).replace('{{NAV}}', navLinks);
const FOOTER = fs.readFileSync(path.join(ROOT, 'build/partials/footer.html'), 'utf8').trim()
  .replace('{{SHARE}}', SHARE).replace(/\{\{REL\}\}/g, REL)
  .replace('{{NAV}}', NAV.map(([h, l]) => `<a href="${REL}${h}">${h === 'books.html' ? 'الكتب' : l}</a>`).join(''))
  .replace('{{TOTAL}}', COUNT).replace('{{DATE}}', UPDATED);

function head({ title, desc, canonical, jsonld }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="article">
<meta property="og:site_name" content="الفهرست">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="ar_AR">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<link rel="icon" href="../assets/favicon.ico" sizes="any">
<link rel="stylesheet" href="../assets/css/theme.css?v=${ASSET_V}">
<link rel="stylesheet" href="../assets/css/site.css?v=${ASSET_V}">
<script type="application/ld+json">${jsonld}</script>
</head>
<body>
${HEADER}
<main class="wrap">
${'__CRUMB__'}
<article class="rec">
<h1 class="rec-title">__TITLE__</h1>
__BODY__
</article>
</main>
${FOOTER}
</body>
</html>`;
}

const SECTION = { 'كتاب': ['books.html', 'الكتب والمخطوطات'], 'رسالة جامعية': ['theses.html', 'الرسائل العلمية'], 'مقال علمي': ['articles.html', 'المقالات العلمية'], 'براءة اختراع': ['patents.html', 'براءات الاختراع'] };

function page({ id, file, title, desc, family, fields, pdf, sourceUrl, interactive, jsonld, siblings }) {
  const [secFile, secLabel] = SECTION[family] || ['index.html', 'الرئيسية'];
  const crumb = `<nav class="crumbs" aria-label="مسار التصفح"><a href="../index.html">الرئيسية</a> › <a href="../${secFile}">${secLabel}</a> › <span>${esc(trim(title, 70))}</span></nav>`;
  const rows = fields.filter(([, v]) => v).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  const body = `
<div class="rec-meta">
${pdf ? `<a class="btn bp" href="${esc(pdf)}" rel="nofollow noopener" target="_blank">تحميل الملف</a>` : ''}
${sourceUrl ? `<a class="btn bg" href="${esc(sourceUrl)}" rel="nofollow noopener" target="_blank">المصدر الأصلي</a>` : ''}
<a class="btn bg" href="../${interactive}">صفحة السجل التفاعلية</a>
</div>
<table class="rec-table">${rows}</table>
<p class="rec-note">سجل ${esc(family)} في الفهرست · الرابط الدائم: <a href="${BASE}/rec/${file}">${BASE}/rec/${file}</a> · <a href="index.html">فهرس النسخ الثابتة</a></p>
${siblings && siblings.length ? `<section class="rec-rel"><h2>سجلات ذات صلة</h2><ul>${siblings.map(([sid, st, sfile]) => `<li><a href="${sfile}">${esc(trim(st, 90))}</a></li>`).join('')}</ul></section>` : ''}`;
  const crumbLd = JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${BASE}/index.html` },
    { '@type': 'ListItem', position: 2, name: secLabel, item: `${BASE}/${secFile}` },
    { '@type': 'ListItem', position: 3, name: trim(title, 110), item: `${BASE}/rec/${file}` },
  ] });
  const html = head({ title, desc, canonical: `${BASE}/rec/${file}`, jsonld }).replace('</head>', `<script type="application/ld+json">${crumbLd}</script>\n</head>`)
    .replace('__CRUMB__', crumb).replace('__TITLE__', esc(title)).replace('__BODY__', body);
  return html;
}

// ── اختيار السجلات ─────────────────────────────────────────────
const picks = [];

// كتب: الأكثر نسخًا (سجل واحد يجمع نسخه) ثم الأكمل بيانات ثم اللي ليه ملف
{
  const rows = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'data/books/meta'))) {
    if (!f.endsWith('.json')) continue;
    const d = readJSON(path.join(ROOT, 'data/books/meta', f)) || [];
    for (const r of d) {
      const copies = Array.isArray(r[15]) ? r[15].length : 0;
      const pdf = r[10] || '';
      const title = String(r[1] || '');
      if (!pdf || !r[2] || !goodTitle(title)) continue;   // عنوان حقيقي + مؤلف + ملف
      const arB = /[\u0600-\u06FF]/.test(title);
      const score = copies * 10 + (pdf ? 5 : 0) + (r[2] ? 2 : 0) + (r[3] ? 1 : 0) + (r[5] ? 1 : 0) + (title.length > 30 ? 2 : 0) + (arB ? 8 : 0) + (title.length >= 25 ? 2 : 0);
      rows.push({ r, score, copies });
    }
  }
  rows.sort((a, b) => b.score - a.score || String(a.r[0]).localeCompare(String(b.r[0])));
  for (const { r } of rows.slice(0, PER.books)) {
    const id = r[0], title = r[1] || '', author = r[2] || '', publisher = r[3] || '', date = r[5] || '', lang = r[6] || '', pages = r[7] || '', subject = r[8] || '', provider = r[12] || '', pdf = r[10] || '';
    picks.push({
      family: 'كتاب', id, groupKey: 'b:' + String(author || publisher || provider).trim(), title: trim(title, 120) || 'كتاب',
      desc: trim(`${title}${author ? ' — ' + author : ''}${publisher ? ' · ' + publisher : ''}${date ? ' · ' + date : ''} · ${provider} · الفهرست`, 300),
      fields: [['المؤلف', author], ['الناشر', publisher], ['السنة', date], ['اللغة', lang], ['الصفحات', pages], ['الموضوع', subject], ['المصدر', provider], ['عدد النسخ المجمّعة', r[15] ? String(r[15].length) : '']],
      pdf, sourceUrl: pdf || '', interactive: `book.html?id=${encodeURIComponent(id)}`,
      jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Book', name: title, author: author ? { '@type': 'Person', name: author } : undefined, publisher, datePublished: date, inLanguage: lang, numberOfPages: pages || undefined, url: `${BASE}/rec/${encodeURIComponent(id)}.html`, isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: BASE } })
    });
  }
}

// رسائل: لها ملف + مؤلف + جامعة + سنة، مع سقف ٣٠ لكل جامعة عشان التوزيع
{
  const rows = [];
  const byUni = new Map();
  for (const f of fs.readdirSync(path.join(ROOT, 'data/rec'))) {
    if (!f.endsWith('.json')) continue;
    const d = readJSON(path.join(ROOT, 'data/rec', f)) || {};
    for (const [id, r] of Object.entries(d)) {
      if (!r[15] || !r[2] || !r[5] || !r[6] || !goodTitle(r[0])) continue;
      const arT = /[\u0600-\u06FF]/.test(String(r[0] || ''));
      rows.push({ id, r, score: (r[14] ? 2 : 0) + (r[2] ? 2 : 0) + (r[5] ? 1 : 0) + (r[6] ? 1 : 0) + (r[10] ? 1 : 0) + (arT ? 6 : 0) + (String(r[0] || '').length >= 25 ? 2 : 0) });
    }
  }
  rows.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
  let thesisCount = 0;
  for (const { id, r } of rows) {
    const uni = r[5] || '';
    const n = byUni.get(uni) || 0;
    if (n >= 60) continue;
    byUni.set(uni, n + 1);
    const title = r[0] || '', author = r[2] || '', year = r[6] || '', degree = r[7] || '', lang = r[8] || '', topic = r[12] || '', source = r[13] || '', pdf = r[15] || '';
    picks.push({
      family: 'رسالة جامعية', id, groupKey: 't:' + String(uni).trim(), title: trim(title, 120) || 'رسالة',
      desc: trim(`${title}${author ? ' — ' + author : ''}${uni ? ' · ' + uni : ''}${year ? ' · ' + year : ''} · الفهرست`, 300),
      fields: [['الباحث', author], ['الجامعة', uni], ['الكلية/القسم', r[4] || ''], ['السنة', year], ['الدرجة', degree], ['اللغة', lang], ['الموضوع', topic], ['المصدر', source]],
      pdf, sourceUrl: r[14] || pdf, interactive: `thesis.html?id=${encodeURIComponent(id)}`,
      jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Thesis', name: title, author: author ? { '@type': 'Person', name: author } : undefined, inSupportOf: degree || undefined, datePublished: year, inLanguage: lang, url: `${BASE}/rec/${encodeURIComponent(id)}.html`, publisher: uni ? { '@type': 'Organization', name: uni } : undefined })
    });
    if (++thesisCount >= PER.theses) break;
  }
}

// مقالات: ملف + مؤلف + مجلة + سنة
{
  const rows = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'data/art/meta'))) {
    if (!f.endsWith('.json')) continue;
    const d = readJSON(path.join(ROOT, 'data/art/meta', f)) || [];
    for (const r of d) {
      if (!r[10] || !r[2] || !r[3] || !r[8] || !goodTitle(r[1])) continue;
      rows.push({ r, score: (r[14] ? 1 : 0) + (r[2] ? 2 : 0) + (r[3] ? 1 : 0) + (r[8] ? 1 : 0) + (r[4] ? 1 : 0) });
    }
  }
  rows.sort((a, b) => b.score - a.score || String(a.r[0]).localeCompare(String(b.r[0])));
  for (const { r } of rows.slice(0, PER.articles)) {
    const id = r[0], title = r[1] || '', authors = r[2] || '', journal = r[3] || '', year = r[8] || '', lang = r[9] || '', pdf = r[10] || '';
    picks.push({
      family: 'مقال علمي', id, groupKey: 'a:' + String(journal).trim(), title: trim(title, 120) || 'مقال',
      desc: trim(`${title}${authors ? ' — ' + authors : ''}${journal ? ' · ' + journal : ''}${year ? ' · ' + year : ''} · الفهرست`, 300),
      fields: [['المؤلفون', authors], ['المجلة', journal], ['ISSN', r[4] || ''], ['المجلد/العدد', [r[5], r[6]].filter(Boolean).join(' / ')], ['الصفحات', r[7] || ''], ['السنة', year], ['اللغة', lang]],
      pdf, sourceUrl: r[11] || pdf, interactive: `article.html?id=${encodeURIComponent(id)}`,
      jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'ScholarlyArticle', name: title, author: authors ? authors.split(/[;,،]/).map(x => ({ '@type': 'Person', name: x.trim() })).filter(x => x.name) : undefined, isPartOf: journal ? { '@type': 'Periodical', name: journal } : undefined, datePublished: year, inLanguage: lang, url: `${BASE}/rec/${encodeURIComponent(id)}.html` })
    });
  }
}

// براءات
{
  const rows = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'data/patents/meta'))) {
    if (!f.endsWith('.json.gz')) continue;
    const d = readGzJSON(path.join(ROOT, 'data/patents/meta', f)) || [];
    for (const r of d) {
      if (!r[1] || !r[8] || !goodTitle(r[1])) continue;
      rows.push({ r, score: (r[9] ? 3 : 0) + (r[2] ? 2 : 0) + (r[3] ? 1 : 0) + (r[4] ? 1 : 0) });
    }
  }
  rows.sort((a, b) => b.score - a.score || String(a.r[0]).localeCompare(String(b.r[0])));
  for (const { r } of rows.slice(0, PER.patents)) {
    const id = r[0], title = r[1] || '', inv = r[2] || '', applicant = r[3] || '', pub = r[4] || '', lang = r[8] || '', abs = r[9] || '', url = r[10] || '', source = r[12] || '', country = r[13] || '';
    picks.push({
      family: 'براءة اختراع', id, groupKey: 'p:' + String(applicant || country).trim(), title: trim(title, 120) || 'براءة',
      desc: trim(`${title}${inv ? ' — ' + inv : ''}${applicant ? ' · ' + applicant : ''}${pub ? ' · ' + pub : ''} · ${source} · الفهرست`, 300),
      fields: [['المخترعون', inv], ['مقدّم الطلب', applicant], ['تاريخ النشر', pub], ['الدولة', country], ['اللغة', lang], ['الملخص', trim(abs, 400)], ['المصدر', source]],
      pdf: '', sourceUrl: url, interactive: `patent.html?id=${encodeURIComponent(id)}`,
      jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Patent', name: title, inventor: inv ? inv.split(/[;,،]/).map(x => ({ '@type': 'Person', name: x.trim() })).filter(x => x.name) : undefined, datePublished: pub, url: `${BASE}/rec/${encodeURIComponent(id)}.html`, identifier: id })
    });
  }
}

// ── الكتابة ────────────────────────────────────────────────────
// أسماء الملفات: بلا «/» (GitHub Pages بيرجع 404 على %2F) — نقطة بدل الشرطة
for (const p of picks) {
  p.file = fname(p.id);
  if (p.jsonld && p.jsonld.includes(encodeURIComponent(p.id) + '.html')) {
    p.jsonld = p.jsonld.split(encodeURIComponent(p.id) + '.html').join(p.file);
  }
}
const FILE_OF = new Map(picks.map(p => [p.id, p.file]));

// تجميع الأشقاء: نفس الجامعة/المجلة/الناشر — روابط داخلية بتخلّي جوجل يوصل للصفحات بالزحف
{
  const groups = new Map();
  for (const p of picks) {
    const g = p.groupKey || '';
    if (!g) continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([p.id, p.title, p.file]);
  }
  for (const p of picks) {
    const g = p.groupKey || '';
    const list = (groups.get(g) || []).filter(([sid]) => sid !== p.id).slice(0, 8);
    p.siblings = list.length ? list : [];
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let bytes = 0;
const urls = [];
const FILES = {};
for (const p of picks) {
  const html = page(p);
  fs.writeFileSync(path.join(OUT, p.file), html);
  bytes += Buffer.byteLength(html);
  urls.push(`${BASE}/rec/${p.file}`);
  FILES[p.id] = p.file;
}

// ── فهرس الصفحات الثابتة (hub) + ملف بيانات للواجهة ────────────────────────────
const HUB_SIZE = 1000;
const hubs = [];
for (let i = 0; i < picks.length; i += HUB_SIZE) hubs.push(picks.slice(i, i + HUB_SIZE));
const hubFile = i => (i === 0 ? 'index.html' : `index-${i + 1}.html`);
const hubNav = hubs.map((_, i) => `<a href="${hubFile(i)}"${i === 0 ? ' class="on"' : ''}>${i + 1}</a>`).join(' ');
hubs.forEach((chunk, i) => {
  const title = `فهرس السجلات ذات النسخة الثابتة — صفحة ${i + 1} من ${hubs.length}`;
  const items = chunk.map(p => `<li><a href="${p.file}">${esc(trim(p.title, 110))}</a> <span class="hub-fam">${esc(p.family)}</span></li>`).join('\n');
  const hubLd = JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url: `${BASE}/rec/${hubFile(i)}`, isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: BASE }, mainEntity: { '@type': 'ItemList', numberOfItems: chunk.length, itemListElement: chunk.slice(0, 100).map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: `${BASE}/rec/${p.file}`, name: trim(p.title, 110) })) } });
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="فهرس ${num(picks.length)} سجل من الفهرست لهم نسخ ثابتة قابلة للفهرسة — صفحة ${i + 1}.">
<link rel="canonical" href="${BASE}/rec/${hubFile(i)}">
<link rel="stylesheet" href="../assets/css/theme.css?v=${ASSET_V}">
<link rel="stylesheet" href="../assets/css/site.css?v=${ASSET_V}">
<script type="application/ld+json">${hubLd}</script>
<style>.hub-list{columns:2;column-gap:2rem;list-style:none;padding:0;font-size:14px;line-height:1.9}@media(max-width:700px){.hub-list{columns:1}}.hub-list li{break-inside:avoid}.hub-fam{color:#8a7a5c;font-size:12px}.on{font-weight:700;text-decoration:none}</style>
</head>
<body>
${HEADER}
<main class="wrap">
<h1>${esc(title)}</h1>
<p>${num(picks.length)} سجل بمراجع دائمة. الصفحات: ${hubNav} · <a href="${BASE}/rec/index.html">الفهرس</a></p>
<ul class="hub-list">
${items}
</ul>
<p>الصفحات: ${hubNav}</p>
</main>
${FOOTER}
</body>
</html>`;
  fs.writeFileSync(path.join(OUT, hubFile(i)), html);
  urls.push(`${BASE}/rec/${hubFile(i)}`);
});

// ملف بيانات للواجهة التفاعلية: هل للسجل نسخة ثابتة؟
const recStatic = {
  count: picks.length,
  base: `${BASE}/rec/`,
  pattern: '<id>.html (URL-encoded id)',
  byFamily: picks.reduce((a, p) => (a[p.family] = (a[p.family] || 0) + 1, a), {}),
  ids: picks.map(p => p.id),
  files: FILES,
};
// خرائط مساعدة للبناء: العائلة + العنوان لكل معرّف (للروابط الثابتة في HTML)
const FAMKEY = { 'كتاب': 'books', 'رسالة جامعية': 'theses', 'مقال علمي': 'articles', 'براءة اختراع': 'patents' };
const famMap = {}, titleMap = {};
for (const p of picks) { famMap[p.id] = FAMKEY[p.family] || ''; titleMap[p.id] = p.title; }
fs.writeFileSync(path.join(ROOT, 'data/rec-static-fam.json'), JSON.stringify(famMap));
fs.writeFileSync(path.join(ROOT, 'data/rec-static-titles.json'), JSON.stringify(titleMap));

const jsonOut = JSON.stringify(recStatic);
fs.writeFileSync(path.join(ROOT, 'data/rec-static.json'), jsonOut);
fs.writeFileSync(path.join(ROOT, 'data/rec-static.json.gz'), zlib.gzipSync(Buffer.from(jsonOut), { level: 9 }));

// خريطة موقع منفصلة للسجلات
const sm = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${u}</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>`).join('\n')}\n</urlset>\n`;
fs.writeFileSync(path.join(ROOT, 'sitemap-records-1.xml'), sm);

const byFam = {};
for (const p of picks) byFam[p.family] = (byFam[p.family] || 0) + 1;
console.log(JSON.stringify({ pages: picks.length, hubs: hubs.length, byFamily: byFam, mb: +(bytes / 1048576).toFixed(1), avgKB: +(bytes / picks.length / 1024).toFixed(1) }, null, 1));
