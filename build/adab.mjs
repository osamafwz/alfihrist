// مكتبة الأدب — مولّد الصفحات: adab.html (الواجهة) + adab-ar.html + adab-world.html
// المصادر: data/adab/authors.json (صور كومنز) + ماستر الكتب (أعمال كل أديب).
// ممنوع: أي لينك من الرئيسية، أي سطر «الترتيب ثابت»، أي صورة غير حقيقية.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUTH = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'adab', 'authors.json'), 'utf8'));
const MASTER = path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz');
const OVERRIDES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'adab', 'genre-overrides.json'), 'utf8'));
const SIZES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'adab', 'sizes.json'), 'utf8'));
const PAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'adab', 'pages.json'), 'utf8'));
// فهرس معرّفات الكتب المنشورة فعلاً: أي عمل مش موجود فيه مالوش صفحة، فلازم مايتعرضش
const IDMAP = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'data', 'books', 'idmap.json.gz'))));
const cleanTitle = t => norm(t).replace(/^book\s+/, '').replace(/\[\d+\]/g, ' ').replace(/---.*$/, ' ').replace(/\s+/g, ' ').trim();

const norm = s => String(s || '')
  .replace(/[\u064b-\u0652\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ').trim();

// التصنيف من عنوان العمل نفسه فقط — مش من تاج الموقع المصدر ولا من حقل الموضوع
const STUDY = /دراسه|دراسة|تحليليه|تحليلية|معجم|حضور|البنيه|بنية|نقد|مقارنه|مقارنة|منهج|قراءه|قراءة|بحث|ابحاث|أبحاث/;

const GENRE = [
  // شعر: ديوان/قصائد صريحة، ومن غير «ديوان الرسائل» أو «ديوان المبتدأ» (مش شعر)
  ['شعر', /^(ديوان|قصائد|معلقات|مطولات|اشعار)(?=\s|$)|(^|\s)(ديوان شعري|قصائد|معلقات)(?=\s|$)/],
  ['مسرح', /مسرحيه|مسرحيات|^مسرح(?=\s|$)|دراما/],
  ['مذكرات', /(^|\s)مذكرات(?=\s|$)|مذكراتي|ذكرياتي|اوراقي|^حياتي|^رحل/],
  ['روايه', /روايه|روايات/],
  ['فكر', /فكر|فلسف|عقيد|عبقري|حضار|اخلاق|وجود|اسلام|اديان|اجتماع|سياس/],
];

function genreOf(title, subject) {
  const t = (norm(title) + ' ' + norm(subject)).replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'متفرقات';
  // أي عنوان فيه علامة دراسة/نقد ما ينفعش يتحسب شعر أو رواية أو مسرح
  if (STUDY.test(t)) {
    return /فكر|فلسف|عقيد|عبقري|حضار|اخلاق|وجود|اسلام|اديان|اجتماع|سياس/.test(t) ? 'فكر' : 'متفرقات';
  }
  // «ديوان الرسائل» و«ديوان المبتدأ» مش دواوين شعر
  if (/ديوان/.test(t) && /الرسائل|المبتدا|الانشاء|الخراج/.test(t)) {
    return /تاريخ|فكر/.test(t) ? 'فكر' : 'متفرقات';
  }
  for (const [g, re] of GENRE) if (re.test(t)) return g;
  return 'متفرقات';
}

const authors = [...AUTH.arabic.map(a => ({ ...a, section: 'ar' })), ...AUTH.world.map(a => ({ ...a, section: 'world' }))];
// كلمات عامة ما تنفعش مفتاح لوحدها (ابن خلدون ≠ ابن رشد)، فبنشيلها من المفاتيح
const STOP = new Set(['ابن', 'ابو', 'ابي', 'بن', 'امرؤ', 'ال', 'امرء']);
const idx = authors.map(a => {
  const words = norm(a.name).split(' ').filter(w => w.length > 2 && !STOP.has(w));
  return { a, key: norm(a.name), keys: words.length ? words : norm(a.name).split(' ').filter(w => w.length > 2) };
});

const works = new Map(authors.map(a => [a.name, []]));
const seen = new Set();
const seenT = new Set();

const rl = readline.createInterface({ input: fs.createReadStream(MASTER).pipe(zlib.createGunzip()), crlfDelay: Infinity });
let rows = 0;
for await (const line of rl) {
  if (!line.trim()) continue;
  rows++;
  let r;
  try { r = JSON.parse(line); } catch { continue; }
  const author = norm(r[2]);
  if (!author) continue;
  const segs = author.split(/[,،;\/]/).map(x => x.trim());
  for (const it of idx) {
    if (!it.keys.length) continue;
    const surname = it.keys[it.keys.length - 1];
    const rev = it.keys.slice().reverse().join(' ');
    const hit = segs.some(sg => {
      const w = sg.split(' ').filter(Boolean);
      if (sg === it.key || sg === rev) return true;
      // اللقب لازم يكون آخر كلمة في المقطع، والمقطع ٣ كلمات أو أقل
      return w.length > 0 && w.length <= 3 && w[w.length - 1] === surname && it.keys.every(k => sg.includes(k));
    });
    if (!hit) continue;
    const list = works.get(it.a.name);
    // مفيش قطع هنا: بنجمع كل الأعمال وبعدين نرتّب ونختار الأنضف
    const tt = norm(r[1]);
    const aboutHim = (surname.length > 2 && tt.includes(surname))
      && /دراسه|دراسة|نقد|تحقيق|عن حياه|عن حياته|حياته|اعماله|أعماله|سيرته|مؤلفاته/.test(tt);
    if (aboutHim) continue;
    const k = it.a.name + '|' + r[0];
    if (seen.has(k)) continue;
    const tk = it.a.name + '#' + cleanTitle(r[1]);
    if (seenT.has(tk)) continue;
    seenT.add(tk);
    seen.add(k);
    // العدّاد = اللي له ملف كامل بس
    if (!(r[10] || r[11])) continue;
    if (!(r[0] in IDMAP)) continue;   // مفيش صفحة كتاب لهذا المعرّف في الموقع
    const pg = PAGES[r[0]] != null ? Number(PAGES[r[0]]) : parseInt(String(r[7] || '').trim(), 10);
    const sz = SIZES[r[0]] || 0;
    list.push({ id: r[0], t: r[1], y: (r[5] || '').slice(0, 4), g: OVERRIDES[r[0]] || genreOf(r[1], r[8]), pdf: true, p: Number.isFinite(pg) ? pg : 0, s: sz });
  }
}
rl.close();

// ترتيب أعمال كل أديب: اللي له PDF الأول، وبعدين العنوان الأقصر
for (const [name, list] of works) {
  list.sort((a, b) => (b.pdf ? 1 : 0) - (a.pdf ? 1 : 0) || String(a.t || '').length - String(b.t || '').length);
  works.set(name, list.slice(0, 300));
}

const byName = {};
for (const a of authors) byName[a.name] = works.get(a.name) || [];

const CSS = `
:root{--bg:#faf7f0;--card:#fffdf8;--ink:#2b2118;--muted:#7a6a55;--gold:#b08a3e;--line:#e8ddc9;--deep:#1f3d2b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:"Noto Naskh Arabic","Amiri",system-ui,sans-serif;direction:rtl}
a{color:inherit;text-decoration:none}
.wrap{max-width:1180px;margin:0 auto;padding:0 18px}
header.top{border-bottom:1px solid var(--line);background:rgba(255,253,248,.9);position:sticky;top:0;z-index:9;backdrop-filter:blur(6px)}
header.top .wrap{display:flex;align-items:center;gap:18px;height:64px}
.brand{font-weight:700;font-size:20px;letter-spacing:.2px}.brand span{color:var(--gold);font-size:12px;display:block;font-weight:400}
nav{display:flex;gap:22px}nav a{color:var(--muted);font-size:15px;white-space:nowrap}
h1{font-size:34px;margin:26px 0 6px}.lead{color:var(--muted);margin:0 0 22px;font-size:17px;line-height:1.7}
.cards{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:22px 0 30px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:26px;display:block;transition:.15s}
.card:hover{border-color:var(--gold);transform:translateY(-2px)}
.card h2{margin:0 0 8px;font-size:26px}.card p{margin:0;color:var(--muted);line-height:1.8;font-size:15px}
.card .n{margin-top:14px;color:var(--gold);font-size:13px}
.card .row{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-top:18px}
.card .row .who{text-align:center}
.card .row img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:50%;border:2px solid var(--line);background:#f1ece1}
.card .row .cap{font-size:11px;color:var(--muted);margin-top:5px;line-height:1.35}
.strip{display:flex;gap:14px;overflow-x:auto;padding:6px 0 18px}
.strip .p{flex:0 0 auto;width:104px;text-align:center}
.strip img{width:104px;height:104px;object-fit:cover;border-radius:50%;border:2px solid var(--line);background:#eee}
.strip .nm{font-size:12px;color:var(--muted);margin-top:6px;line-height:1.4}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}
.tab{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 18px;cursor:pointer;font:inherit;color:var(--muted)}
.tab.on{background:var(--deep);color:#fff;border-color:var(--deep)}
.search{width:100%;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--card);font:inherit;margin-bottom:18px}
.grid{display:grid;grid-template-columns:repeat(6,1fr);gap:16px}
.pc{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px;text-align:center;cursor:pointer}
.pc:hover{border-color:var(--gold)}
.pc img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;background:#eee}
.pc .nm{font-size:13px;margin-top:8px;line-height:1.5}.pc .c{font-size:11px;color:var(--gold)}
.pc.empty img{opacity:.25}
.panel{display:none;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;margin:18px 0}
.panel.on{display:block}
.panel h3{margin:0 0 12px;font-size:22px}
.wl{list-style:none;margin:0;padding:0}
.wl li{padding:9px 0;border-bottom:1px dashed var(--line);display:flex;gap:10px;justify-content:space-between;font-size:15px}
.wl li:last-child{border:0}.wl .y{color:var(--muted);font-size:13px}
.none{color:var(--muted);font-size:14px}
footer{margin-top:40px;padding:26px 0;border-top:1px solid var(--line);color:var(--muted);font-size:13px}
@media(max-width:860px){.cards{grid-template-columns:1fr}.grid{grid-template-columns:repeat(3,1fr)}h1{font-size:26px}}
`;

function head(title, extra = '') {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · المكتبة الأدبية</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;700&display=swap" rel="stylesheet">
<style>${CSS}</style>${extra}</head><body>`;
}

const HEADER = `<header class="top"><div class="wrap">
<a class="brand" href="index.html">الفهرست<span>ALFIHRIST</span></a>
<nav><a href="adab.html">المكتبة الأدبية</a><a href="adab-ar.html">الأدب العربي</a><a href="adab-world.html">الأدب العالمي</a></nav>
</div></header>`;

const FOOTER = `<footer><div class="wrap">المكتبة الأدبية · الصور من ويكيميديا كومنز بتراخيصها المذكورة في صفحة كل أديب · النصوص والملفات على مسؤولية المكتبة الأصلية.</div></footer>`;

function portrait(a, size = '') {
  if (!a.file) return `<div class="pc empty"><div style="aspect-ratio:1;border-radius:10px;background:#f1ece1;display:flex;align-items:center;justify-content:center;color:#c9bda6;font-size:12px">لا صورة</div><div class="nm">${a.name}</div><div class="c">${(byName[a.name] || []).length} عمل</div></div>`;
  return `<div class="pc" data-name="${a.name}"><img loading="lazy" src="${a.file}" alt="${a.name}"><div class="nm">${a.name}</div><div class="c">${(byName[a.name] || []).length} عمل</div></div>`;
}

// ---------- الواجهة ----------
const pick6 = list => list.filter(a => a.file).slice(0, 6);
const arSix = pick6(AUTH.arabic);
const wSix = pick6(AUTH.world);
const rowHtml = list => `<div class="row">${list.map(a => `<div class="who"><img src="${a.file}" alt="${a.name}"><div class="cap">${a.name}</div></div>`).join('')}</div>`;
const landing = `${head('المكتبة الأدبية')}${HEADER}
<main class="wrap">
<h1>المكتبة الأدبية</h1>
<p class="lead">الأدب العربي والأدب العالمي في مكان واحد: أديب ← أعماله في الفهرست.</p>
<div class="cards">
  <a class="card" href="adab-ar.html"><h2>الأدب العربي</h2>
    <p>من المتنبي إلى نجيب محفوظ: شعر ورواية ومسرح وفكر ومذكرات.</p>
    <p>${AUTH.arabic.length} أديبًا، والأعمال مربوطة بسجلات الفهرست.</p>
    ${rowHtml(arSix)}
    <div class="n">ادخل القسم ←</div></a>
  <a class="card" href="adab-world.html"><h2>الأدب العالمي</h2>
    <p>شكسبير ودوستويفسكي وتولستوي وغيرهم بالأسماء الكاملة.</p>
    <p>${AUTH.world.length} أديبًا، والأعمال المترجمة في الفهرست.</p>
    ${rowHtml(wSix)}
    <div class="n">ادخل القسم ←</div></a>
</div>
</main>${FOOTER}</body></html>`;

// ---------- صفحات الأقسام ----------
function sectionPage(section, title, authorsList) {
  const data = authorsList.map(a => ({
    n: a.name, f: a.file || '', w: (byName[a.name] || []).map(w => [w.id, w.t, w.y, w.g, w.p || 0, w.s || 0]),
    cr: a.commons || '', li: a.license || '', ar: a.artist || '',
  }));
  const tabs = [['روايه', 'الروايات'], ['مسرح', 'المسرح'], ['فكر', 'الفكر'], ['شعر', 'الشعر'], ['مذكرات', 'المذكرات'], ['متفرقات', 'متفرقات']];
  return `${head(title)}${HEADER}
<main class="wrap">
<h1>${title}</h1>
<p class="lead">اختر القسم ثم الأديب.</p>
<div class="tabs" id="tabs">${tabs.map(([k, l], i) => `<button class="tab${i === 0 ? ' on' : ''}" data-g="${k}">${l}</button>`).join('')}</div>
<input class="search" id="q" placeholder="ابحث باسم الأديب أو عنوان العمل…">
<div class="grid" id="grid"></div>
<div class="panel" id="panel"><h3 id="pname"></h3><ul class="wl" id="plist"></ul><p class="none" id="pcred"></p></div>
</main>${FOOTER}
<script>
const DATA = ${JSON.stringify(data)};
const GEN = {'روايه':'روايه','مسرح':'مسرح','فكر':'فكر','شعر':'شعر','مذكرات':'مذكرات','متفرقات':'متفرقات'};
let g = 'روايه';
const grid = document.getElementById('grid'), panel = document.getElementById('panel');
function normQ(s){return String(s||'').replace(/[\u064b-\u0652\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ').trim();}
function render(){
  const raw = document.getElementById('q').value.trim();
  const q = normQ(raw);
  // كل قسم بأهله: الأديب يظهر بس لو عنده عمل واحد على الأقل في القسم ده
  const counted = w => (w[4] || 0) >= 30 || ((w[4] || 0) === 0 && (w[5] || 0) >= 500000);
  let list = DATA.filter(a => a.w.some(w => w[3] === g));
  const secCount = (a, sec) => { const inSec = a.w.filter(w => w[3] === sec); const c = inSec.filter(counted).length; return c || inSec.length; };
  // البحث بيشتغل على كل الأقسام
  if (q) {
    const score = a => {
      const nm = normQ(a.n);
      if (nm === q) return 100;
      if (nm.includes(q)) return 90;
      let best = 0;
      for (const w of a.w) {
        const t = normQ(w[1]);
        if (t === q) best = Math.max(best, 80);
        else if (t.startsWith(q)) best = Math.max(best, 70);
        else if (t.includes(q)) best = Math.max(best, 50);
      }
      return best;
    };
    // الأديب المسجّل من غير أي عمل مايظهرش في الشبكة (ولا في البحث) لحد ما يتحصد له عمل — يظهر أوتوماتيك أول ما يبقى له أعمال
    const byName = DATA.filter(a => a.w.length && normQ(a.n).includes(q));
    if (byName.length) list = byName.slice().sort((a, b) => score(b) - score(a));
    else {
      const scored = DATA.filter(a => a.w.length).map(a => [a, score(a)]).filter(x => x[1] > 0);
      const top = Math.max(0, ...scored.map(x => x[1]));
      list = scored.filter(x => x[1] === top).map(x => x[0]);
    }
  }
  if (g === 'فكر') list = list.slice().sort((x, y) => (x.n === 'عباس محمود العقاد' ? -1 : y.n === 'عباس محمود العقاد' ? 1 : 0));
  if (!list.length) { grid.innerHTML = '<p class="none" style="grid-column:1/-1">' + (q ? 'مفيش نتائج للبحث ده.' : 'مفيش أعمال من القسم ده في الفهرست لحد الآن.') + '</p>'; return; }
  grid.innerHTML = list
    .map(a => '<div class="pc' + (a.f ? '' : ' empty') + '" data-name="' + a.n + '">' +
      (a.f ? '<img loading="lazy" src="' + a.f + '" alt="' + a.n + '">' : '<div style="aspect-ratio:1;border-radius:10px;background:#f1ece1;display:flex;align-items:center;justify-content:center;color:#c9bda6;font-size:12px">لا صورة</div>') +
      '<div class="nm">' + a.n + '</div><div class="c">' + (() => {
        let sec = g;
        if (q && normQ(a.n).includes(q)) {
          return a.w.length + ' عمل';
        }
        if (q) {
          let hit = null, best = -1;
          for (const w of a.w) {
            const t = normQ(w[1]);
            const sc = t === q ? 3 : t.startsWith(q) ? 2 : t.includes(q) ? 1 : 0;
            if (sc > best) { best = sc; hit = w; }
          }
          if (hit && best > 0) sec = hit[3];
          else if (!a.w.some(w => w[3] === g)) sec = a.w[0] ? a.w[0][3] : g;
        }
        return secCount(a, sec) + ' ' + GEN[sec];
      })() + '</div></div>').join('');
}
function open(name){
  const a = DATA.find(x => x.n === name); if (!a) return;
  document.getElementById('pname').textContent = a.n;
  const ws = a.w.filter(w => w[3] === g)
    .sort((x, y) => { const k = w => ((w[4] || 0) >= 30 || ((w[4] || 0) === 0 && (w[5] || 0) >= 500000)) ? 1 : 0; return k(y) - k(x); });
  document.getElementById('plist').innerHTML = ws.length
    ? ws.map(w => '<li><a href="book.html?id=' + encodeURIComponent(w[0]) + '">' + (w[1]||'') + '</a><span class="y">' + (w[2]||'') + '</span></li>').join('')
    : '<li class="none">مفيش أعمال من القسم ده في الفهرست لحد الآن.</li>';
  document.getElementById('pcred').textContent = a.cr ? ('الصورة: ويكيميديا كومنز · ' + (a.li||'') + (a.ar ? ' · ' + a.ar : '')) : '';
  panel.classList.add('on');
  panel.scrollIntoView({behavior:'smooth', block:'nearest'});
}
grid.addEventListener('click', e => { const c = e.target.closest('.pc'); if (c) open(c.dataset.name); });
document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('on'));
  b.classList.add('on'); g = b.dataset.g; render(); panel.classList.remove('on');
});
document.getElementById('q').addEventListener('input', render);
render();
</script></body></html>`;
}

const out = {
  'adab.html': landing,
  'adab-ar.html': sectionPage('ar', 'الأدب العربي', AUTH.arabic),
  'adab-world.html': sectionPage('world', 'الأدب العالمي', AUTH.world),
};
for (const [f, html] of Object.entries(out)) fs.writeFileSync(path.join(ROOT, f), html, 'utf8');
const counts = authors.map(a => `${a.name}:${(byName[a.name] || []).length}`).filter(s => !s.endsWith(':0'));
console.log(JSON.stringify({ rows, pages: Object.keys(out), authors: authors.length,
  withWorks: counts.length, sample: counts.slice(0, 8), noImage: authors.filter(a => !a.file).map(a => a.name) }, null, 1));
