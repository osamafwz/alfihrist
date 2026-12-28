import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { norm, indexTokens, shardKey, shardFile } from '../assets/js/text.js';
import { renderHome } from './home.mjs';
import { writeListPages } from './lists.mjs';
import { isUniversityName } from './university-name.mjs';
import { loadTheses } from './theses-stream.mjs';
import { loadPrep } from './prep-load.mjs';

// ── تقطيع البناء (البيئة بتقتل أي عملية بعد ~١٠٠ ثانية): مؤشر تقدّم + ميزانية زمنية ──
const SLICE_S = Number(process.env.SLICE_SECONDS || 0);
const T_BUILD = Date.now();
const PROG_F = '/tmp/build-progress.json';
let PROG = (() => { try { return JSON.parse(fs.readFileSync(PROG_F, 'utf8')); } catch { return {}; } })();
const saveProg = () => { try { fs.writeFileSync(PROG_F, JSON.stringify(PROG)); } catch (e) {} };
const outOfTime = () => SLICE_S > 0 && (Date.now() - T_BUILD) / 1000 > SLICE_S;
const SEC_ORDER = ['topics', 'unis', 'isced'];
const secStart = sec => {
  const c = PROG.cursor;
  if (!c) return 0;
  const a = SEC_ORDER.indexOf(sec), b = SEC_ORDER.indexOf(c.sec);
  if (a < b) return -1;
  if (a === b) return c.i;
  return 0;
};
const secSet = (sec, i) => { PROG.cursor = { sec, i }; saveProg(); };
const secDone = sec => { PROG.cursor = null; saveProg(); };
const sliceExit = (sec, i, total) => { secSet(sec, i); console.log('SLICE ' + sec + ' ' + i + '/' + total + ' uptime=' + process.uptime().toFixed(1)); process.exit(0); };



// رام: البناء بيستهلك ~1.5 جيجا وبيقع بـ OOM لو الحد الافتراضي (1 جيجا). بنعيد تشغيل نفسنا
// بالفلاج لو مش موجود، عشان ما يتنسيش في أي أمر أو سكربت.
if (!process.execArgv.some(a => a.startsWith('--max-old-space-size'))) {
  const rr = spawnSync(process.execPath, ['--max-old-space-size=14336', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(rr.status === null ? 1 : rr.status);
}

// تصنيف ISCED-F 2013 يُحدَّث من السجلات قبل بناء الصفحات (بدون أي تخمين: الحقول الصريحة فقط).
const ROOT0 = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// ISCED قبل تحميل الماستر: isced.py محتاج رام لوحده (الماستر + node مع بعض = OOM على ٢ جيجا).
// الشاردات بتتكتب بتبديل ذرّي في آخر البناء، فمفيش لحظة data/rec فاضي. ولو التصنيف طلع صفر، البناء يقف ويقول.
// قانون المولى الدائم: قائمة حظر الأسماء (data/blocklist.json) — البناء يقف لو أي سجل محظور لسه موجود.
if (!process.env.BLOCKLIST_SKIP) {
  try {
    execFileSync('python3', [path.join(ROOT0, 'build', 'blocklist-apply.py'), '--check'], { stdio: 'inherit' });
  } catch (e) {
    const code = e && (e.status != null ? e.status : e.code);
    if (code === 2) {
      throw new Error('blocklist: فيه سجل محظور في الماستر — البناء متوقف ومفيش نشر. شغّل build/blocklist-apply.py');
    }
    // فشل الفحص نفسه = مش «نظيف». البناء يقف ومفيش نشر (fail-closed).
    throw new Error('blocklist: الفحص نفسه فشل (exit ' + code + ') — البناء متوقف ومفيش نشر.');
  }
}

const DEPT_JUNK = /^(?:theses?|'?s\s+theses|doctoral\s+dissertations?|masters?\s+dissertations?|master'?s\s+theses|research|articles?|papers?|رسائل|رسائل الماجستير|رسائل الدكتوراه)$/i;
function cleanDept(v) {
  let s = String(v || '').replace(/\u0640/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(/^\s*\d+\s*[\.\)\-:]\s*/, '').trim();
  const m = s.match(/^(?:masters?|doctoral)\s+dissertations?\s*:\s*(.+?)(?:\s*[—–-]\s*college of .*)?$/i);
  if (m) s = m[1].trim();
  s = s.replace(/\s*[—–-]\s*college of .*$/i, '').trim();
  if (DEPT_JUNK.test(s)) return '';
  return s;
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// فهرس بحث الكتب لازم يتزامن مع books.jsonl في كل بناء — خطوة إجبارية.
// (المصدر الوحيد للحقيقة هو الماستر؛ الفهرس القديم بيفضل يشاور على مواضع قديمة لو اتجاهل.)
try {
  // إعادة بناء فهرس الكتب مطلوبة بس لما ميتا الكتب تتغيّر: لو الميتا أقدم من مانيفست الفهرس
  // يبقى الفهرس متزامن بالفعل (نفس المدخلات = نفس المخرجات)، وبنوفّر إعادة بناء ٦٦٦ ألف سجل كل بناء.
  const bkMetaDir = path.join(ROOT, 'data', 'books', 'meta');
  const bkIxDir = path.join(ROOT, 'data', 'books', 'ix');
  const newestMeta = (() => {
    try {
      const fs2 = fs;
      let mx = 0;
      for (const f of fs2.readdirSync(bkMetaDir)) {
        if (!f.endsWith('.json')) continue;
        const t = fs2.statSync(path.join(bkMetaDir, f)).mtimeMs;
        if (t > mx) mx = t;
      }
      return mx;
    } catch { return Infinity; }
  })();
  const ixTime = (() => {
    try {
      let mx = 0;
      for (const f of fs.readdirSync(bkIxDir)) {
        const t = fs.statSync(path.join(bkIxDir, f)).mtimeMs;
        if (t > mx) mx = t;
      }
      return mx;
    } catch { return 0; }
  })();
  if (process.env.BOOKS_IX_FORCE === '1' || !(ixTime > 0) || newestMeta > ixTime) {
    execFileSync('python3', [path.join(ROOT, 'build', 'books', 'index-from-meta.py')], { stdio: 'inherit' });
  } else {
    console.log('books ix: ميتا الكتب أقدم من الفهرس — متزامن، تخطي إعادة البناء');
  }
} catch (e) {
  console.error('فشل بناء فهرس الكتب — البناء اتوقف: ' + e.message);
  process.exit(1);
}
const BASE = 'https://osamafwz.github.io/alfihrist';
const SLOGAN = 'الفهرست';
const LOGO = 'assets/logo-96.png';
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const PER_PAGE = 30;
// cache-busting version for static assets: changes whenever css/js change
const OG_IMAGE = (() => {
  const files = fs.readdirSync(path.join(ROOT, 'assets')).filter(f => /^og-cover-[0-9a-f]+\.png$/.test(f)).sort();
  return files.length ? 'assets/' + files[files.length - 1] : 'assets/og.png';
})();
const SHARE_HTML = fs.readFileSync(path.join(ROOT, 'build/partials/share.html'), 'utf8').trim();
const ASSET_V = (() => {
  // نفس حساب build/stamp-assets.py: كل ملفات css/js بعد شيل أي ?v= قديم
  const h = crypto.createHash('sha1');
  const dirs = ['assets/css', 'assets/js'];
  const files = [];
  for (const d of dirs) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).sort()) {
      if (/\.(css|js)$/.test(f)) files.push(path.join(d, f));
    }
  }
  for (const f of files) {
    let buf = fs.readFileSync(path.join(ROOT, f));
    buf = Buffer.from(buf.toString('utf8').replace(/\?v=[0-9a-z]+/g, ''), 'utf8');
    h.update(buf);
  }
  return h.digest('hex').slice(0, 10);
})();

// الماستر بقى كبير: بنقراه streaming سجل ورا سجل بدل ما نحمّله كله في الرام
// (كان JSON.parse للملف كامل بيخلّي البناء يموت OOM على سيرفر ٢ جيجا)
// PREP=1: قراءة السجلات من مخرَج المرحلة الأولى (data/prep) بدل الماستر — الذاكرة أقل بـ٣٧٠ ميجا.
// مفعّل افتراضيًا بعد التحقق: نفس مجموعة السجلات لكل ملف ونفس الأعداد، والترتيب ثابت بين تشغيلين.
// PREP=0 بيرجّع القراءة من الماستر مباشرة.
// الـprep لازم يبقى أحدث من الماستر، وإلا الصفحة بتتغذى من لقطة قديمة والرسائل الجديدة ما بتظهرش.
// (اتفاق 2026-12-25: الماستر كان 18:36 والـprep 13:33 — 386 سجل في الماستر ما وصلوش الصفحة)
const PREP_F = path.join(ROOT, 'data/prep/recs.jsonl.gz');
const MASTER_F = fs.existsSync(path.join(ROOT, 'data/master/theses.json.gz'))
  ? path.join(ROOT, 'data/master/theses.json.gz')
  : path.join(ROOT, 'data/theses.json.gz');
if (process.env.PREP !== '0' && fs.existsSync(PREP_F) && fs.existsSync(MASTER_F)
    && fs.statSync(MASTER_F).mtimeMs > fs.statSync(PREP_F).mtimeMs + 1000) {
  console.log('prep قديم — إعادة توليده من الماستر');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build', 'prep.mjs')], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('prep.mjs فشل — البناء متوقف بدل ما ينشر أرقام قديمة');
  console.log('prep اتجدد');
}
const USE_PREP = process.env.PREP !== '0' && fs.existsSync(PREP_F);
const data = USE_PREP
  ? await loadPrep(path.join(ROOT, 'data/prep/recs.jsonl.gz'))
  : await loadTheses(fs.existsSync(path.join(ROOT, 'data/master/theses.json.gz')) ? path.join(ROOT, 'data/master/theses.json.gz') : path.join(ROOT, 'data/theses.json.gz'));
if (USE_PREP) console.log('prep: ' + data.records.length + ' سجل من data/prep');
const topicDefs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/topics.json'), 'utf8')).topics;
const RECS = data.records;
const MEMDBG = !!process.env.MEMDBG;
const T0MEM = Date.now();
const mem = tag => { if (MEMDBG) console.log('MEM ' + tag + ' t=' + ((Date.now() - T0MEM) / 1000).toFixed(1) + 's rss=' + Math.round(process.memoryUsage().rss / 1048576) + 'MB'); };
mem('load');
const DIGITAL = [];
const ART_TOTAL = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/art/manifest.json'), 'utf8')).count || 0; } catch { return 0; }
})();
const BOOKS_TOTAL = (() => {
  try { const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/books/manifest.json'), 'utf8')); return m.groups || m.count || 0; } catch { return 0; }
})();

// أعداد مقالات المجلات تُحسب من عائلة المقالات نفسها وقت البناء (مش رقم مخزّن)
function recountJournals() {
  const dir = path.join(ROOT, 'data', 'art', 'meta');
  const counts = new Map();
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!/\.json(\.gz)?$/.test(f)) continue;
    let raw = fs.readFileSync(path.join(dir, f));
    if (f.endsWith('.gz')) { try { raw = zlib.gunzipSync(raw); } catch { continue; } }
    let arr; try { arr = JSON.parse(raw.toString('utf8')); } catch { continue; }
    if (!Array.isArray(arr)) continue;
    for (const r of arr) {
      const j = String((r && r[3]) || '').trim();
      if (j) { counts.set(j, (counts.get(j) || 0) + 1); n++; }
    }
  }
  return { counts, n };
}

const MAG_TOTAL = (() => {
  try {
    const p = path.join(ROOT, 'data/art/journals.json');
    const list = JSON.parse(fs.readFileSync(p, 'utf8'));
    // JOURNALS_SKIP: تجنّب قراءة كل شاردات المقالات في الرام (ذروة ذاكرة عالية على ٢ جيجا)
    const counts = process.env.JOURNALS_SKIP ? new Map() : recountJournals().counts;
    let fixed = 0;
    const out = list.map(([name, oldCount]) => {
      const c = counts.get(name);
      if (c === undefined) return [name, oldCount];
      if (c !== oldCount) fixed++;
      return [name, c];
    });
    out.sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'ar'));
    fs.writeFileSync(p, JSON.stringify(out));
    console.log('journals recounted: ' + fixed + ' counts fixed, ' + out.length + ' journals');
    return out.length;
  } catch (e) {
    // لو ملفات data/art/meta مش موجودة في نسخة الشغل، منسيبش الرقم صفر — عدد المجلات من journals.json نفسه
    let n = 0;
    try { n = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/art/journals.json'), 'utf8')).length; } catch {}
    console.log('journals recount skipped (' + e.message + ') — using journals.json length: ' + n);
    return n;
  }
})();
const HERO_STATS = [
  ['الكتب', BOOKS_TOTAL, 'books.html'],
  ['الرسائل العلمية', RECS.length, 'theses.html'],
  ['المقالات العلمية', ART_TOTAL, 'articles.html'],
  ['المجلات العلمية', MAG_TOTAL, 'magazines.html'],
];

// المجلات مش سجلات: المجلة وعاء والمقال جواه — فمش بتتحسب في الإجمالي (قرار المستخدم ٢٦ ديسمبر)
const GRAND_TOTAL = () => RECS.length + DIGITAL.length + ART_TOTAL + BOOKS_TOTAL + PATENTS_TOTAL;
const PATENTS_TOTAL = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/patents/manifest.json'), 'utf8')).count || 0; } catch { return 0; }
})();
try { fs.writeFileSync(path.join(ROOT, 'data', 'grand_total.json'), JSON.stringify({ total: GRAND_TOTAL() })); } catch {}
mem('hero-done');
let DEAD_LINKS = new Set();
try { DEAD_LINKS = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'dead-links.json'), 'utf8')).ids || []); } catch {}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('en-US');
const trim = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/[\s،,.:;]+$/, '') + '…'; };
const DEG = { ma: 'ماجستير', phd: 'دكتوراه', diploma: 'دبلوم عالي' };
const LANG = { ar: 'العربية', en: 'الإنجليزية', fr: 'الفرنسية', other: 'لغة أخرى' };
const AR = /[\u0600-\u06FF]/;

/* ---------- prepare records ---------- */
const SOURCE_NAME = { auk: 'مستودع الجامعة الأمريكية بالكويت', nusud: 'مستودع جامعة النيل (السودان)', alquds: 'مستودع جامعة القدس', najah: 'مكتبة النجاح الرقمية', qspace: 'QSpace (جامعة قطر)',
  uaeu: 'Scholarworks@UAEU', auce: 'AUC Knowledge Fountain', ust: 'مستودع جامعة العلوم والتكنولوجيا', adu: 'مستودع جامعة أبوظبي',
  sba: 'مستودع جامعة سيدي بلعباس', karbala: 'المستودع الرقمي العراقي (جامعة كربلاء)', old: 'فهرس الرسائل العربية',
  asu: 'مستودع جامعة عين شمس', sustech: 'مستودع جامعة السودان للعلوم والتكنولوجيا', bouira: 'مستودع جامعة البويرة',
  biskra: 'مستودع جامعة بسكرة', bejaia: 'مستودع جامعة بجاية', setif: 'مستودع جامعة سطيف', mascara: 'مستودع جامعة معسكر',
  alg1: 'مستودع جامعة الجزائر 1', tlemcen: 'مستودع جامعة تلمسان', bahrain: 'مستودع جامعة البحرين',
  sharjah: 'مستودع جامعة الشارقة', damascus: 'مستودع جامعة دمشق',
  mandumah: 'بنك المعرفة المصري (دار المنظومة)' };
let i = 0;
for (const r of RECS) {
  r.i = i++;
  const sourceUrl = (r.url || '').trim();
  r.sourceUrl = sourceUrl;
  r.url = `thesis.html?id=${encodeURIComponent(r.id)}`;
  r.langLabel = LANG[r.language] || 'العربية';
  r.degLabel = DEG[r.degree] || '';
  r.titleAr = AR.test(r.title) ? r.title : '';
  r.titleEn = r.title_en || (AR.test(r.title) ? '' : r.title);
  r.collegeAr = cleanDept(r.college || '');
  r.topicLinks = [];
  r.urlCanon = `${BASE}/thesis.html?id=${encodeURIComponent(r.id)}`;
  r.urlHref = sourceUrl || (r.handle ? `https://hdl.handle.net/${r.handle}` : (r.download || ''));
  r.linkDead = r.linkStatus === 'dead' || !/^https?:\/\//.test(r.urlHref);
  const dl = (r.download || '').trim();
  r.fileHref = (/^https?:\/\//.test(dl) && !DEAD_LINKS.has(r.id)) ? dl : '';
  r.sourceName = SOURCE_NAME[r.source] || 'مستودع جامعي';
}
const LANG_COUNT = { ar: RECS.filter(r => !r.language || r.language === 'ar').length, en: RECS.filter(r => r.language === 'en').length, other: RECS.filter(r => r.language && r.language !== 'ar' && r.language !== 'en').length };
const correctedUniversityIds = new Set(['najah-17687','najah-17407']);
for (const r of RECS) if (correctedUniversityIds.has(r.id)) r.university = '';
const UNI_COUNT = new Map();
const uniKey = s => String(s || 'غير محددة').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\s+/g, ' ').trim();
const UNI_VARIANTS = new Map();
for (const r of RECS) { const u = r.university || 'غير محددة'; const k = uniKey(u); if (!UNI_VARIANTS.has(k)) UNI_VARIANTS.set(k, new Map()); const m = UNI_VARIANTS.get(k); m.set(u, (m.get(u) || 0) + 1); }
const UNI_CANON = new Map();
for (const [k, m] of UNI_VARIANTS) { const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; for (const name of m.keys()) UNI_CANON.set(name, best); }
const canonUni = u => UNI_CANON.get(u || 'غير محددة') || (u || 'غير محددة');
for (const r of RECS) { const u = canonUni(r.university); UNI_COUNT.set(u, (UNI_COUNT.get(u) || 0) + 1); }
const UNIS = [...UNI_COUNT.entries()].sort((a, b) => b[1] - a[1]);
const DIRECTORY_UNIS = UNIS.filter(([name]) => isUniversityName(name));
const YEARS = [...new Set(RECS.map(r => r.year).filter(Boolean))].sort((a, b) => b - a);

mem('prepare');
/* ---------- universities: slug + pages ---------- */
const AR2LAT = { 'ا':'a','أ':'a','إ':'e','آ':'aa','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'e','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a','ة':'a','ء':'','ئ':'e','ؤ':'o','ﻻ':'la' };
function uniSlug(name) {
  let out = '';
  for (const ch of String(name || '').normalize('NFKC')) {
    if (AR2LAT[ch] != null) out += AR2LAT[ch];
    else if (/[a-zA-Z0-9]/.test(ch)) out += ch.toLowerCase();
    else out += '-';
  }
  out = out.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (out || 'uni').slice(0, 44).replace(/-$/, '');
}
const UNI_META = new Map();
UNIS.forEach(([name, count], n) => {
  const slug = uniSlug(name);
  const base = `${n + 1}-${slug}`;
  UNI_META.set(name, { name, count, n, slug, first: `${base}.html`, url: `uni/${base}.html` });
});
const UNI_ID = new Map(UNIS.map(([name], n) => [name, n]));

mem('unis');
/* ---------- topics ---------- */
const TOPIC_ICON = { business: '▤', social: '◉', education: '▧', engineering: '⌘', medicine: '✚', literature: '文',
  science: '⚗', law: '§', sharia: '۞', computing: '⌨', psychology: '◌', agriculture: '♧', arts: '✧', sport: '◇', other: '＋' };
const topics = [];
for (const t of topicDefs) {
  const members = RECS.filter(r => r.topic === t.slug);
  if (!members.length) continue;
  topics.push({ slug: t.slug, name: t.name, count: members.length, records: members, url: `topic/${t.slug}.html`, icon: TOPIC_ICON[t.slug] || '◆' });
}
topics.sort((a, b) => ((a.slug === 'other') - (b.slug === 'other')) || b.count - a.count);
const topicBySlug = new Map(topics.map(t => [t.slug, t]));
for (const r of RECS) { const t = topicBySlug.get(r.topic); if (t) r.topicLinks = [t]; }

mem('topics');
/* ---------- similar (grouped, cheap) ---------- */
const groups = new Map();
for (const r of RECS) {
  const k = (r.topic || 'other') + '|' + norm(r.college || r.university || '').slice(0, 40);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
for (const list of groups.values()) list.sort((a, b) => (a.year || 0) - (b.year || 0) || a.i - b.i);
for (const r of RECS) {
  const k = (r.topic || 'other') + '|' + norm(r.college || r.university || '').slice(0, 40);
  let list = groups.get(k);
  if (!list || list.length < 5) list = topicBySlug.get(r.topic)?.records || list || [];
  const idx = list.indexOf(r);
  const picks = [];
  if (idx >= 0) {
    for (let d = 1; d < list.length && picks.length < 4; d++) {
      if (list[idx - d]) picks.push(list[idx - d]);
      if (list[idx + d] && picks.length < 4) picks.push(list[idx + d]);
    }
  }
  if (picks.length < 4) for (const o of list) { if (picks.length >= 4) break; if (o !== r && !picks.includes(o)) picks.push(o); }
  r.similar = picks.slice(0, 4);
}

/* ---------- html helpers ---------- */
// الهيدر قالب واحد مشترك: build/partials/header.html + nav.json
const NAV = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/partials/nav.json'), 'utf8'));
const HEADER_TPL = fs.readFileSync(path.join(ROOT, 'build/partials/header.html'), 'utf8');
function head({ title, desc, canonical, rel, ogType = 'website', jsonld = '', extra = '', ogTitle = '', titleExact = '' }) {
  const t = titleExact || (title ? `${title} · الفهرست` : 'الفهرست · فهرس الرسائل الجامعية العربية');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="theme-color" content="#F7F3EA">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google-site-verification" content="1swqpMjNG2n2olaf3LB7yR4zHtHNVXCDbIQmTpEt3Ng" />
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta http-equiv="Pragma" content="no-cache">
<meta http-equiv="Expires" content="0">
<title>${esc(t)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<link rel="manifest" href="${BASE}/manifest.json">
<link rel="apple-touch-icon" href="${BASE}/assets/pwa/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="الفهرست">
<meta name="apple-mobile-web-app-status-bar-style" content="default">

<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="الفهرست">
<meta property="og:title" content="${esc(ogTitle || t)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${BASE}/${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="الفهرست — فهرس الرسائل الجامعية العربية">
<meta name="twitter:image" content="${BASE}/${OG_IMAGE}">
<meta name="twitter:image:alt" content="الفهرست — فهرس الرسائل الجامعية العربية">
<meta property="og:locale" content="ar_AR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(ogTitle || t)}">
<meta name="twitter:description" content="${esc(desc)}">
<link rel="icon" href="${rel}assets/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="${rel}assets/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="${rel}assets/favicon-16.png">
<link rel="preload" as="font" type="font/woff2" href="${rel}assets/fonts/plex-ar-400.woff2" crossorigin>
<link rel="preload" as="font" type="font/woff2" href="${rel}assets/fonts/kufi-ar.woff2" crossorigin>
<link rel="stylesheet" href="${rel}assets/css/theme.css?v=${ASSET_V}">
<link rel="stylesheet" href="${rel}assets/css/site.css?v=${ASSET_V}">
${jsonld ? `<script type="application/ld+json">${jsonld}</script>` : ''}
${extra}
</head>
<body>`;
}
const MARK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg>';
const GRAND = () => RECS.length + DIGITAL.length + ART_TOTAL + BOOKS_TOTAL + PATENTS_TOTAL; // المجلات سطر لوحدها، مش في الإجمالي
const REPO_COUNT = (() => { try { const n = new Set(RECS.map(r => r.source || r.provider).filter(Boolean)).size; return n || 21; } catch (e) { return 21; } })();
// الأرقام المنشورة: الجامعات من دليل الجامعات المنشور (بدون «غير محددة»)،
// والمستودعات = اتحاد مصادر الرسائل ومزوّدي الكتب، والمجالات = حقول ISCED العامة.
const PUB_UNIS = (() => {
  try {
    const u = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/uni/index.json'), 'utf8'));
    return Array.isArray(u) ? u.length : (Number(u.count) || UNIS.length);
  } catch { return UNIS.length; }
})();
const BOOK_PROVIDERS = (() => {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/books/manifest.json'), 'utf8'));
    return (m.providers || []).map(x => (Array.isArray(x) ? x[0] : x)).filter(Boolean);
  } catch { return []; }
})();
const REPOS = (() => {
  const all = new Set();
  for (const r of RECS) { const v = r.source || r.provider; if (v) all.add(String(v).trim()); }
  for (const v of BOOK_PROVIDERS) all.add(String(v).trim());
  return all.size || REPO_COUNT;
})();
const FIELDS = (() => {
  try {
    const ic = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/isced.json'), 'utf8'));
    return Object.keys((ic.taxonomy || {}).broad || {}).length || 11;
  } catch { return 11; }
})();
// المصدر الواحد للأرقام: data/stats.json يُكتب هنا — قبل توليد أي صفحة —
// عشان home.mjs وlists.mjs يقرآ أرقام البناء الحالي مش السابق.
// التعريف: grand_total = رسائل + كتب + مقالات + براءات (المجلات حاويات، خارج الجمع).
// عالم ISCED = مصنّف + غير مصنّف (رسائل+كتب+مقالات)؛ البراءات خارجه،
// وpending = سجلات أُضيفت بعد آخر تشغيل تصنيف.
function writeStats() {
  const mf = p => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch { return {}; } };
  const booksMf = mf('data/books/manifest.json'), artMf = mf('data/art/manifest.json'),
        patMf = mf('data/patents/manifest.json'), ic = mf('data/isced.json');
  const counts = ic.counts || {};
  const famTotal = f => Number((counts[f] || {}).total || 0);
  const universe = famTotal('theses') + famTotal('books') + famTotal('articles');
  const classified = ['theses', 'books', 'articles']
    .reduce((a, f) => a + Number((counts[f] || {}).classified || 0), 0);
  const ledger = mf('data/added-ledger.json');
  const stats = {
    total: RECS.length,
    grand_total: GRAND(),
    theses: RECS.length,
    books: BOOKS_TOTAL,
    articles: ART_TOTAL,
    patents: PATENTS_TOTAL,
    magazines: MAG_TOTAL,
    languages: LANG_COUNT,
    universities: PUB_UNIS,
    repositories: REPOS,
    fields: FIELDS,
    topics: topics.length,
    books_with_pdf: Number(booksMf.withPdf || 0),
    articles_with_pdf: Number(artMf.withPdf || 0),
    patents_with_doc: Number(patMf.withDoc || patMf.withPdf || 0),
    added_today: Object.values(ledger).filter(d => d === BUILD_DATE).length,
    isced: {
      classified, unclassified: universe - classified, universe,
      patents_excluded: PATENTS_TOTAL,
      pending: GRAND() - PATENTS_TOTAL - universe,
      by_family: { theses: famTotal('theses'), books: famTotal('books'), articles: famTotal('articles') },
    },
    updated: BUILD_DATE,
  };
  if (stats.theses + stats.books + stats.articles + stats.patents !== stats.grand_total)
    throw new Error('stats: مجموع العائلات لا يساوي grand_total — البناء متوقف');
  fs.writeFileSync(path.join(ROOT, 'data', 'stats.json'), JSON.stringify(stats, null, 1));
  fs.writeFileSync(path.join(ROOT, 'data', 'grand_total.json'), JSON.stringify({ total: stats.grand_total }));
  return stats;
}
writeStats();
const YEAR_RANGE = (() => { const y = YEARS.map(v => Number(String(v).replace(/[^0-9]/g, ''))).filter(n => Number.isFinite(n) && n > 1800 && n < 2100); return y.length ? `${Math.min(...y)}–${Math.max(...y)}` : ''; })();

function header(rel, current) {
  const links = NAV.map(([h, l]) => `<a href="${rel}${h}"${current === h ? ' class="on"' : ''}>${l}</a>`).join('');
  return `<header class="hdr" data-el="site.header" data-el-name="الهيدر"><div class="hin">
  <a class="brand" href="${rel}index.html"><span class="mark">${MARK_SVG}</span><span class="bt"><strong>الفهرست</strong><small>ALFIHRIST</small></span></a>
  <nav class="nav" data-el="site.nav" data-el-name="قائمة التنقل" aria-label="التنقل الرئيسي">${links}</nav>
  <div class="hact"><a class="btn bg bsm" href="${rel}isced.html">التخصصات</a><a class="btn bp bsm" href="${rel}theses.html">بحث</a></div>
</div></header>`;
}

function footerChrome(rel, current = '') {
  const G = num(GRAND());
  return `<footer class="ft" data-el="site.footer" data-el-name="الفوتر"><div class="fti">
  <div class="ftop">
    <div class="fbrand">
      <a class="brand" href="${rel}index.html"><span class="mark">${MARK_SVG}</span><span class="bt"><strong>الفهرست</strong><small>ALFIHRIST</small></span></a>
      <p>فهرس ${G} سجل من مستودعات مفتوحة، بحث عربي في العنوان والمؤلف والجهة.</p>
    </div>
    <div class="fcol"><h4>المحتوى</h4><ul>
      <li><a href="${rel}theses.html">الرسائل العلمية</a></li>
      <li><a href="${rel}books.html">الكتب والمخطوطات</a></li>
      <li><a href="${rel}articles.html">المقالات العلمية</a></li>
      <li><a href="${rel}magazines.html">المجلات العلمية</a></li>
      <li><a href="${rel}patents.html">براءات الاختراع</a></li>
    </ul></div>
    <div class="fcol"><h4>الفهرست</h4><ul>
      <li><a href="${rel}isced.html">التصنيف الأكاديمي</a></li>
      <li><a href="${rel}universities.html">الجامعات</a></li>
      <li><a href="${rel}about.html">عن الفهرست</a></li>
      <li><a href="${rel}contact.html">تواصل معنا</a></li>
    </ul></div>
    <div class="fcol"><h4>مبادئنا</h4><ul>
      <li><a href="${rel}about.html">بدون تسجيل</a></li>
      <li><a href="${rel}about.html">بدون إعلانات</a></li>
      <li><a href="${rel}about.html">بدون بيع بيانات</a></li>
      <li><a href="${rel}about.html">تحميل من المصدر</a></li>
    </ul></div>
  </div>
  <div class="fbot"><span>© الفهرست</span>${SHARE_HTML}<span>${num(PUB_UNIS)} جامعة · ${num(REPOS)} مستودعًا · ${num(FIELDS)} مجالًا · آخر تحديث ${BUILD_DATE}</span></div>
</div></footer>
<nav class="bbar" aria-label="تنقل الموبايل">
  <a href="${rel}index.html"${current === 'index.html' ? ' class="on"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 11 12 4l8 7v9H4z"/></svg>الرئيسية</a>
  <a href="${rel}theses.html"${current === 'theses.html' ? ' class="on"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6"/></svg>الرسائل</a>
  <a href="${rel}books.html"${current === 'books.html' ? ' class="on"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 4h7v16H4zM13 4h7v16h-7z"/></svg>الكتب</a>
  <a href="${rel}articles.html"${current === 'articles.html' ? ' class="on"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 3h12v18l-6-3-6 3z"/><path d="M9 8h6"/></svg>المقالات</a>
  <a href="${rel}isced.html"${current === 'isced.html' ? ' class="on"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 6h16M4 12h16M4 18h10"/></svg>التخصصات</a>
</nav>
`;
}
function footer(rel, current = '') {
  return footerChrome(rel, current) + `
<script src="${rel}assets/js/site.js?v=${ASSET_V}" defer></script>
<script src="${rel}assets/js/page.js?v=${ASSET_V}" defer></script>
<script type="module" src="${rel}assets/js/counts.js?v=${ASSET_V}"></script>
<script>if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})}).catch(function(){});}if(window.caches&&caches.keys){caches.keys().then(function(ks){ks.forEach(function(k){caches.delete(k)})}).catch(function(){})}</script>
</body>
</html>`;
}
const write = (rel, html) => { const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, html); };
function pager(cur, total, hrefOf) {
  if (total <= 1) return '';
  const out = [];
  if (cur > 1) out.push(`<a href="${hrefOf(cur - 1)}" rel="prev">السابق</a>`);
  const wanted = new Set([1, total, cur, cur - 1, cur + 1, cur - 2, cur + 2].filter(n => n >= 1 && n <= total));
  const list = [...wanted].sort((a, b) => a - b);
  let prev = 0;
  for (const n of list) {
    if (n - prev > 1) out.push('<span class="gap">…</span>');
    out.push(n === cur ? `<span class="on" aria-current="page">${num(n)}</span>` : `<a href="${hrefOf(n)}">${num(n)}</a>`);
    prev = n;
  }
  if (cur < total) out.push(`<a href="${hrefOf(cur + 1)}" rel="next">التالي</a>`);
  return `<nav class="pager" aria-label="ترقيم الصفحات">${out.join('')}</nav>`;
}
const recordCard = (r, rel = '') => `<article class="card">
  <div class="ctop">
    <h4 class="ct"><a href="${rel}${r.url}" dir="auto">${esc(trim(r.title, 190))}</a></h4>
    <div class="badges">${r.topicLinks[0] ? `<span class="b b-topic">${esc(r.topicLinks[0].name)}</span>` : ''}${r.degLabel ? `<span class="b b-deg">${esc(r.degLabel)}</span>` : ''}<span class="b b-lang">${esc(r.langLabel)}</span></div>
  </div>
  <div class="cm">${r.author ? `<span class="a">${esc(trim(r.author, 46))}</span>` : ''}<span>${esc(canonUni(r.university))}</span>${r.year ? `<span>${esc(r.year)}</span>` : ''}${r.collegeAr ? `<span>${esc(trim(r.collegeAr, 40))}</span>` : ''}</div>
  ${r.abstract ? `<p class="cab">${esc(trim(r.abstract, 230))}</p>` : ''}
  <div class="cf"><span class="cs">المصدر: <b>${esc(r.sourceName || canonUni(r.university))}</b></span><div class="ca"><a class="mb dl" href="${rel}${r.url}">افتح السجل</a></div></div>
</article>`;

/* ---------- record shards + redirect stubs + single thesis page ---------- */
mem('deadlinks-done');
const REC_DIR = path.join(ROOT, 'data', 'rec'), REC_TMP = REC_DIR + '.tmp';
fs.rmSync(REC_TMP, { recursive: true, force: true });
fs.mkdirSync(REC_TMP, { recursive: true });
const SHARDS = 256;
const hashId = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003; return h % SHARDS; };
// كتابة متدفّقة: مفيش نسخة تانية من كل السجلات في الرام (النسخة القديمة كانت بتاكل ~٤٠٠ ميجا وبتوقّع البناء على ٢ جيجا رام)
let thesisCount = 0;
if (!process.env.REC_DONE) {
const recFd = [], recFirst = new Array(SHARDS).fill(true);
for (let n = 0; n < SHARDS; n++) { recFd.push(fs.openSync(path.join(REC_TMP, `${n}.json`), 'w')); fs.writeSync(recFd[n], '{'); }
for (const r of RECS) {
  const tl = r.topicLinks[0] || null;
  const h = hashId(r.id);
  const arr = [r.title, r.titleEn || '', r.author || '', (Array.isArray(r.supervisors) ? r.supervisors.join('، ') : String(r.supervisors || '')), r.collegeAr || '', canonUni(r.university), r.year || '', r.degLabel || '', r.langLabel, r.language === 'en' ? 1 : 0, (Array.isArray(r.subjects) ? r.subjects : String(r.subjects || '').split(/[;,،]/)).filter(Boolean).slice(0, 6).join(' · '), tl ? tl.slug : (r.topic || 'other'), tl ? tl.name : 'مواضيع أخرى', r.sourceName, r.urlHref || '', r.fileHref || '', r.handle || '', (UNI_META.get(canonUni(r.university)) || {}).url || '', r.source || ''];
  fs.writeSync(recFd[h], (recFirst[h] ? '' : ',') + JSON.stringify(r.id) + ':' + JSON.stringify(arr));
  recFirst[h] = false;
  thesisCount++;
}
for (let n = 0; n < SHARDS; n++) { fs.writeSync(recFd[n], '}'); fs.closeSync(recFd[n]); }
// تبديل ذرّي: المجلد القديم ما يتمسحش غير بعد ما الجديد يخلص — لو البناء وقع، الشاردات القديمة بتفضل
fs.rmSync(REC_DIR, { recursive: true, force: true });
fs.renameSync(REC_TMP, REC_DIR);
} else { thesisCount = RECS.length; }
if (process.env.EXIT_AFTER === 'rec') { console.log('EXIT_AFTER=rec uptime=' + process.uptime().toFixed(1)); process.exit(0); }

mem('rec-done');
/* ---------- ISCED: بعد كتابة data/rec الجديدة (ترتيب: rec → isced → صفحات) ---------- */
function runIsced(){
if (!process.env.ISCED_SKIP) {
  execFileSync('python3', [path.join(ROOT0, 'build', 'isced-gate.py')], { stdio: 'inherit' });
  // تقسيم ملفات قوائم isced لأجزاء (عدّاد فوري + أول 500 سجل بدل ملف 15 ميجا)
  try { execFileSync('python3', [path.join(ROOT0, 'build', 'isced-paginate.py')], { stdio: 'inherit' }); }
  catch (e) { console.error('isced-paginate فشل: ' + e.message); }
  let ic = null;
  try { ic = JSON.parse(fs.readFileSync(path.join(ROOT0, 'data', 'isced.json'), 'utf8')); } catch (e) {}
  const tt = ic && ic.counts && ic.counts.theses ? ic.counts.theses.total : 0;
  if (!tt) throw new Error('isced: theses=0 — data/rec فاضي أو isced.py فشل. البناء متوقف بدل ما ينشر تصنيف بصفر.');
  console.log('isced: theses=' + tt + ' classified=' + ic.counts.theses.classified);
}
}
runIsced();
if (process.env.EXIT_AFTER === 'isced') { console.log('EXIT_AFTER=isced uptime=' + process.uptime().toFixed(1)); process.exit(0); }

/* ---------- ISCED-F 2013 (تصنيف التخصصات الموحد) ---------- */
const ISCEDX = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'isced.json'), 'utf8')); } catch (e) { return null; } })();
const ISCED_B = (ISCEDX && ISCEDX.taxonomy.broad) || {};
const ISCED_BCOUNT = b => {
  if (!ISCEDX) return 0;
  let n = 0;
  for (const k of ['theses', 'books', 'articles'])
    for (const [c, v] of Object.entries(ISCEDX.counts[k].by_code)) if (c && c.startsWith(b)) n += v;
  return n;
};
const TOPIC_REDIRECT = { medicine: '09', education: '01', business: '04', law: '042', engineering: '07', social: '03', literature: '02', psychology: '031', sharia: '022', science: '05', computing: '06', arts: '02', agriculture: '08', sport: '1014', other: '' };

mem('x-before-home');
/* ---------- home ---------- */
const arFirst = (a, b) => ((a.language === 'ar' ? 0 : 1) - (b.language === 'ar' ? 0 : 1));
const latest = (() => {
  const pool = [...RECS].filter(r => r.year).sort((a, b) => arFirst(a, b) || b.year - a.year || a.i - b.i);
  const seenU = new Set(), seenT = new Set(), out = [];
  for (const r of pool) { const u = canonUni(r.university), t = r.topic || 'other'; if (seenU.has(u) || seenT.has(t)) continue; seenU.add(u); seenT.add(t); out.push(r); if (out.length >= 40) break; }
  for (const r of pool) { if (out.length >= 40) break; if (!out.includes(r)) out.push(r); }
  return out;
})();
const homeJson = JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite', '@id': BASE + '/#website', name: 'الفهرست', alternateName: 'Al-Fihrist',
      url: BASE + '/', inLanguage: 'ar',
      potentialAction: { '@type': 'SearchAction', target: BASE + '/?q={search_term_string}', 'query-input': 'required name=search_term_string' },
    },
    {
      '@type': 'Organization', '@id': BASE + '/#organization', name: 'الفهرست', alternateName: 'Al-Fihrist',
      url: BASE + '/', logo: { '@type': 'ImageObject', url: BASE + '/assets/logo-96.png' },
    },
  ],
});

// كتلة الهيدر+الهيرو الموحّدة (نفس الرئيسية) — الفرق الوحيد: نص خانة البحث والإجراء
function heroBlock(action, ph, iid) {
  const id = iid || 'q';
  return `<section class="hero">
    <div class="wrap hero-inner">
      <div class="hero-top">
        <div class="hero-lead-row"><p class="hero-lead">ابدأ من هنا.</p><a class="hero-topics" href="isced.html">تصفح حسب التخصص</a></div>
        <div class="hero-stats">${HERO_STATS.map(([label, n, href]) => `<a class="hstat" href="${href}"><span>${num(n)}</span><b>${label}</b></a>`).join('')}</div>
      </div>
      <form class="searchbox" id="search-form" role="search" action="${action}" method="get">
        <span class="glass" aria-hidden="true">⌕</span>
        <input id="${id}" name="q" type="search" placeholder="${ph}" autocomplete="off" spellcheck="false" aria-label="ابحث">
        <button type="button" class="search-clear" id="clear" aria-label="مسح البحث">×</button>
        <button type="submit">ابحث الآن</button>
      </form>
    </div>
  </section>`;
}

writeStats(); // تحديث كتلة ISCED بعد runIsced، قبل أي صفحة
// الرئيسية: تُولَّد من build/home.mjs (قالب المولى، نسخة إنتاج) بنفس أرقام البناء.
const homeRaw = renderHome({
  ROOT, BASE, SLOGAN, BUILD_DATE, OG_IMAGE, jsonld: homeJson,
  thesesCount: RECS.length, latestTheses: latest, ASSET_V,
  providers: [...new Set([...RECS.map(r => r.source || r.provider).filter(Boolean), ...BOOK_PROVIDERS])], yearRange: YEAR_RANGE,
});
// حماية: الرئيسية عندها هيدرها الخاص (app-nav). لو أي غلاف قديم حطّ هيدر الموقع (topbar) فوقها، نشيله
// عشان ما يطلعش هيدرين. حصل مرة بعد دمج، والموقع حيّ فالأحسن نمنعه من المصدر.
const home = homeRaw.replace(/(<body>\s*)<header class="topbar">[\s\S]*?<\/header>\s*/, '$1');
if (home !== homeRaw) console.log('home: removed a duplicate site header injected before the app header');
write('index.html', home);
// صفحات القوايم الخمس (رسائل · كتب · مقالات · مجلات · براءات) — بتتولّد هنا بتصميم الفهرست الموحّد
writeListPages({ ROOT, BASE, head, header, footer, num, esc, trim, RECS, canonUni, SOURCE_NAME, ASSET_V, GRAND, UNIS, LANG_COUNT, YEARS });


const TP_SCRIPT = `(function(){
  var SHARDS = ${SHARDS};
  function hashId(s){ var h=0; for(var i=0;i<s.length;i++){ h=(h*31+s.charCodeAt(i))%100003; } return h%SHARDS; }
  // بعد التسطيح: شظايا data/rec بتتخدم من مضيف الداتا. الصفحة دي عندها محمّل خاص بها
  // (مش gz.js) فكانت بتطلب من الرئيسي وترجع 404 → «مش قادرين نحمّل بيانات الرسالة».
  var DATA_HOST = 'https://osamafwz.github.io/alfihrist-data/';
  function movedUrl(u){
    var norm = String(u).replace(/^((?:\\.\\.?\\/)+)/, '');
    return /^(data\\/(rec|books|art|patents|uni1|uni|isced)\\/|search\\/)/.test(norm) ? DATA_HOST + norm : u;
  }
  function loadGz(url){
    url = movedUrl(url);
    function plain(){ return fetch(url).then(function(r){ if(!r.ok) return null; return r.text().then(function(t){ try{ return JSON.parse(t); }catch(e){ return null; } }); }); }
    if (typeof DecompressionStream === 'undefined') return plain();
    return fetch(url + '.gz').then(function(r){
      if (!r.ok) return plain();
      return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text().then(function(t){ return JSON.parse(t); }).catch(plain);
    }).catch(plain);
  }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function trim(s,n){ s=String(s||'').replace(/\\s+/g,' ').trim(); return s.length<=n?s:s.slice(0,n).replace(/[\\s،,.:;]+$/,'')+'…'; }
  var box=document.getElementById('tp');
  var id=new URLSearchParams(location.search).get('id');
  if(!id){ box.innerHTML='<div class="dead-note">الرابط ناقص. <a href="index.html">ارجع للبحث</a>.</div>'; return; }
  loadGz('data/rec/'+hashId(id)+'.json').then(function(sh){
    var d=sh[id];
    if(!d){
      box.innerHTML='<div class="dead-note">السجل مش موجود في الفهرست. <a href="index.html">ابحث من جديد</a>.</div>';
      return;
    }
    var title=d[0], titleEn=d[1], author=d[2], sup=d[3], college=d[4], uni=d[5], year=d[6], deg=d[7], lang=d[8], isEn=d[9], subs=d[10], tSlug=d[11], tName=d[12], srcName=d[13], src=d[14], dl=d[15], handle=d[16], uniUrl=d[17], srcKey=d[18]||'';
    var canon='https://osamafwz.github.io/alfihrist/thesis.html?id='+encodeURIComponent(id);
    var citation=(author||'')+(year?' ('+year+').':'.')+' '+title+(deg?' [رسالة '+deg+'، '+uni+'].':' [رسالة جامعية، '+uni+'].')+' '+canon;
    var h='';
    h+='<nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><a href="topic/'+esc(tSlug)+'.html">'+esc(tName)+'</a>'+(uniUrl?'<span class="sep">/</span><a href="'+esc(uniUrl)+'">'+esc(uni)+'</a>':'')+'<span class="sep">/</span><strong>'+esc(trim(title,42))+'</strong></nav>';
    h+='<article class="rec-head">';
    h+='<span class="rec-type">سجل أكاديمي · معرّف السجل: '+esc(id)+'</span>';
    h+='<h1 class="rec-title" dir="auto">'+esc(title)+'</h1>';
    if(titleEn && titleEn!==title) h+='<p class="rec-sub" dir="ltr">'+esc(titleEn)+'</p>';
    h+='<div class="badges"><span class="b b-topic">'+esc(tName)+'</span>'+(deg?'<span class="b b-deg">'+esc(deg)+'</span>':'')+(year?'<span class="b b-year">'+esc(year)+'</span>':'')+'<span class="b b-lang">'+esc(lang)+'</span></div>';
    h+='<div class="rec-actions">';
    var sourceOnly = srcKey==='lawcu';
    var dlLabel = srcKey==='asu' ? 'معاينة ١٥ صفحة' : (sourceOnly ? 'صفحة السجل في المكتبة' : 'حمّل PDF');
    var dlAttr = sourceOnly ? '' : ' download';
    var dlIcon = sourceOnly ? '' : ' <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16"/></svg>';
    var dlHref = sourceOnly ? (src || dl) : dl;
    h+= '<span id="dl-slot">'+(dlHref? '<a class="btn bp" href="'+esc(dlHref)+'" target="_blank" rel="noopener"'+dlAttr+'>'+dlLabel+dlIcon+'</a>' : '')+'</span>';
    h+= src && !sourceOnly ? '<a class="btn bg" href="'+esc(src)+'" target="_blank" rel="noopener">صفحة المصدر ↗</a>' : '';
    h+='<button class="btn bg" type="button" data-copy="cite-text">نسخ الاقتباس</button>';
    if(srcName) h+= '<span class="rec-src">مصدر الملف: <b><bdi>'+esc(srcName)+'</bdi></b></span>';
    h+='</div>';
    if(srcKey==='asu' && dl.slice(-4).toLowerCase()==='.pdf') h+='<p class="preview-note">معاينة: أول ١٥ صفحة</p>';
    h+='</article>';
    h+='<div class="rec-grid">';
    h+='<section class="panel"><h3>بيانات الرسالة</h3><dl class="dl">';
    h+='<dt>الباحث</dt><dd>'+esc(author||'غير مذكور')+'</dd>';
    h+='<dt>المشرف</dt><dd>'+esc(sup||'غير مذكور')+'</dd>';
    h+='<dt>الجامعة</dt><dd>'+esc(uni||'غير محددة')+'</dd>';
    h+='<dt>الكلية / القسم</dt><dd>'+esc(college||'غير محددة في المصدر')+'</dd>';
    h+='<dt>السنة</dt><dd>'+esc(year||'غير محددة')+'</dd>';
    h+='<dt>الدرجة العلمية</dt><dd>'+esc(deg||'غير محددة في المصدر')+'</dd>';
    h+='<dt>لغة الرسالة</dt><dd>'+esc(lang)+'</dd>';
    h+='<dt>التخصص</dt><dd><a href="topic/'+esc(tSlug)+'.html">'+esc(tName)+'</a></dd>';
    h+='<dt>مستودع المصدر</dt><dd>'+esc(srcName)+'</dd>';
    h+='<dt>معرّف السجل</dt><dd dir="ltr" style="text-align:right">'+esc(handle||id)+'</dd>';
    if(subs) h+='<dt>موضوعات من المصدر</dt><dd class="full">'+esc(subs)+'</dd>';
    h+='</dl></section>';
    h+='<section class="panel"><h3>رابط المصدر</h3><div class="note-box info">النص الكامل والملف على مسؤولية المستودع الجامعي الأصلي، والفهرست لا يستضيف الملفات.</div><div class="rel-list">';
    h+= src? '<a class="rel" href="'+esc(src)+'" target="_blank" rel="noopener"><span class="rel-title">فتح السجل الجامعي ↗</span><span class="rel-meta">'+esc(srcName||'المصدر')+'</span></a>' : '<div class="note-box">رابط المصدر غير متاح في السجل.</div>';
    h+='<a class="rel" href="contact.html"><span class="rel-title">الإبلاغ عن خطأ في البيانات</span><span class="rel-meta">صفحة التواصل</span></a>';
    h+='</div></section></div>';
;
    h+='<section class="panel" id="cite-sec"><h3>الاقتباس الجاهز</h3><div class="quote"><span id="cite-text">'+esc(citation)+'</span></div><button class="btn bg bsm" type="button" data-copy="cite-text">نسخ الاقتباس</button></section>';
    h+='<section class="panel" id="simsec" style="display:none"><h3>رسائل قريبة في الموضوع</h3><div class="rel-list" id="sim"></div></section>';
    box.innerHTML=h;
    document.title=trim(title,70)+' · الفهرست';
    var ld={'@context':'https://schema.org','@type':'Thesis',name:title,url:canon,inLanguage:(isEn?'en':'ar'),identifier:(handle||id)};
    if(author) ld.author={'@type':'Person',name:author};
    if(uni) ld.publisher={'@type':'Organization',name:uni};
    if(year) ld.datePublished=String(year);
    if(deg) ld.inSupportOf=deg;
    if(subs) ld.about=subs.split(' · ').filter(Boolean);
    var ldJson=JSON.stringify(ld);
    ldJson=ldJson.split('<').join(String.fromCharCode(92)+'u003c');
    var ldEl=document.createElement('script'); ldEl.type='application/ld+json'; ldEl.textContent=ldJson;
    document.head.appendChild(ldEl);
    fetch('data/down-sources.json').then(function(r){ return r.ok? r.json() : {}; }).then(function(m){
      var note=m[srcKey];
      if(!note || !dl) return;
      var slot=document.getElementById('dl-slot');
      if(!slot) return;
      slot.innerHTML='<span class="btn bg off" title="'+esc(note.note||'')+'">الملف غير متاح مؤقتًا من المستودع</span>';
    }).catch(function(){});
    function loadGz(url){
      return fetch(url+'.gz').then(function(r){ if(!r.ok) throw new Error('nogz'); return r.arrayBuffer(); }).then(function(buf){
        if(typeof DecompressionStream==='undefined') return null;
        var st=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(st).text().then(function(t){ return JSON.parse(t); });
      }).catch(function(){ return fetch(url).then(function(r){ return r.ok? r.json(): null; }); });
    }
    function fetchJSONGz(url){
      return fetch(url).then(function(r){
        if(!r.ok) throw new Error('http');
        return r.arrayBuffer();
      }).then(function(buf){
        var u8=new Uint8Array(buf);
        var gz=u8.length>2 && u8[0]===0x1f && u8[1]===0x8b;
        if(!gz) return JSON.parse(new TextDecoder('utf-8').decode(u8));
        if(typeof DecompressionStream==='undefined') return null;
        var st=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(st).text().then(function(t){ return JSON.parse(t); });
      });
    }
    loadGz('data/sim/'+hashId(id)+'.json').then(function(sm){
      var list=(sm&&sm[id])||[];
      if(!list.length) return;
      document.getElementById('simsec').style.display='';
      document.getElementById('sim').innerHTML=list.map(function(o){
        return '<a class="rel" href="thesis.html?id='+encodeURIComponent(o[0])+'"><span class="rel-title">'+esc(trim(o[1],95))+'</span><span class="rel-meta">'+esc(o[2])+' · '+esc(o[3])+' · '+esc(o[4])+'</span></a>';
      }).join('');
    }).catch(function(){});
  }).catch(function(){ box.innerHTML='<div class="dead-note">مش قادرين نحمّل بيانات الرسالة. جرّب تحديث الصفحة.</div>'; });
})();`;

const THESIS_SKELETON = `<article class="rec-head">
  <span class="sk-line w25"></span>
  <div class="sk-line" style="width:88%;height:26px;margin:14px 0"></div>
  <div class="sk-line" style="width:62%;height:26px"></div>
  <div style="display:flex;gap:6px;margin-top:16px"><span class="sk-line" style="width:96px;height:20px;margin:0"></span><span class="sk-line" style="width:64px;height:20px;margin:0"></span><span class="sk-line" style="width:70px;height:20px;margin:0"></span></div>
</article>
<div class="rec-grid"><section class="panel"><h3>بيانات الرسالة</h3><div class="sk-line w80"></div><div class="sk-line w60"></div><div class="sk-line w40"></div></section><section class="panel"><h3>رابط المصدر</h3><div class="sk-line w60"></div><div class="sk-line w40"></div></section></div>`;

const thesisShell = head({
  title: 'صفحة الرسالة',
  desc: 'صفحة رسالة جامعية في الفهرست: العنوان والباحث والمشرف والجامعة وزر تحميل ملف PDF المباشر من المستودع.',
  canonical: BASE + '/thesis.html', rel: '', ogType: 'article',
}) + header('', '') + `
<main class="wrap-sm" id="tp">${THESIS_SKELETON}</main>
` + footer('');
write('thesis.html', thesisShell.replace('</body>', `<script>${TP_SCRIPT}</script>\n</body>`));

mem('lists');
mem('x-topics-start');
/* ---------- topic pages (paginated) ---------- */
if (secStart('topics') === 0) { fs.rmSync(path.join(ROOT, 'topic'), { recursive: true, force: true }); }
fs.mkdirSync(path.join(ROOT, 'topic'), { recursive: true });
let topicPages = 0;
const pageUrls = [];
const orderRecords = rows => [...rows].sort((a, b) => arFirst(a, b) || (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
const TOPIC_START = secStart('topics');
const TOPIC_START_P = (PROG.cursor && PROG.cursor.sec === 'topics' && PROG.cursor.p) ? PROG.cursor.p : 0;
if (TOPIC_START >= 0) for (let TI = TOPIC_START; TI < topics.length; TI++) {
  const t = topics[TI];
  // صفحات التخصصات القديمة بقت تحويل على مجال ISCED المقابل (روابط قديمة ما تتكسرش)
  const target = TOPIC_REDIRECT[t.slug] ? `../isced/${TOPIC_REDIRECT[t.slug]}.html` : '../isced.html';
  const pages = Math.ceil(t.records.length / PER_PAGE);
  for (let p = (TI === TOPIC_START ? TOPIC_START_P : 1); p <= pages; p++) {
    const file = p === 1 ? `topic/${t.slug}.html` : `topic/${t.slug}-${p}.html`;
    const canon = `${BASE}/${file}`;
    const abs = target.replace('../', BASE + '/');
    write(file, `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(t.name)} · الفهرست</title><link rel="canonical" href="${abs}"><meta http-equiv="refresh" content="0;url=${target}"><meta name="robots" content="noindex"></head><body><p><a href="${target}">${esc(t.name)} — تصنيف الموضوعات ISCED-F 2013</a></p></body></html>`);
    topicPages++;
    if (outOfTime()) { PROG.cursor = { sec: 'topics', i: TI, p: p + 1 }; saveProg(); console.log('SLICE topics topic=' + TI + ' page=' + (p + 1) + '/' + pages + ' uptime=' + process.uptime().toFixed(1)); process.exit(0); }
  }
}
if (TOPIC_START >= 0) secDone('topics');
let uniPages = 0;
const UNI_RECS = new Map();
for (const r of RECS) { const u = canonUni(r.university); if (!UNI_RECS.has(u)) UNI_RECS.set(u, []); UNI_RECS.get(u).push(r); }

// صفحة الجامعة بتحمّل أول دفعة خفيفة بس، والباقي ملفات JSON صغيرة بتتضاف بزر «المزيد».
const UNI_BATCH = 20;
const uniCard = r => {
  const topic = r.topicLinks && r.topicLinks[0] ? r.topicLinks[0].name : '';
  const src = SOURCE_NAME[r.provider] || r.university || '';
  const abs = r.abstract ? String(r.abstract).replace(/\s+/g, ' ').slice(0, 120) : '';
  return `<article class="card">
  <div class="ctop">
    <h4 class="ct"><a href="../thesis.html?id=${encodeURIComponent(r.id)}" dir="auto">${esc(trim(r.title, 170))}</a></h4>
    <div class="badges">${topic ? `<span class="b b-topic">${esc(topic)}</span>` : ''}${r.degLabel ? `<span class="b b-deg">${esc(r.degLabel)}</span>` : ''}<span class="b b-lang">${esc(r.langLabel || '')}</span></div>
  </div>
  <div class="cm">${r.author ? `<span class="a">${esc(trim(r.author, 46))}</span>` : ''}<span>${esc(canonUni(r.university))}</span>${r.year ? `<span>${esc(r.year)}</span>` : ''}</div>
  ${abs ? `<p class="cab">${esc(abs)}</p>` : ''}
  <div class="cf"><span class="cs">المصدر: <b>${esc(src)}</b></span><div class="ca"><a class="mb dl" href="../thesis.html?id=${encodeURIComponent(r.id)}">افتح السجل</a></div></div>
</article>`;
};
const uniTuple = r => [r.id, trim(r.title, 170), r.author ? trim(r.author, 46) : '',
  canonUni(r.university), r.year || '', r.degLabel || '', r.langLabel || '',
  (r.topicLinks && r.topicLinks[0] ? r.topicLinks[0].name : ''),
  (r.abstract ? String(r.abstract).replace(/\s+/g, ' ').slice(0, 120) : ''),
  SOURCE_NAME[r.provider] || r.university || ''];
const uniDir = path.join(ROOT, 'data', 'uni');
fs.mkdirSync(uniDir, { recursive: true });
const MORE_SCRIPT = `<script>
(function(){
  var b=document.getElementById('uniMore'); if(!b) return;
  b.addEventListener('click', function(){
    var n=b.getAttribute('data-next'); b.disabled=true; b.textContent='جارٍ التحميل…';
    fetch('../data/uni/'+b.getAttribute('data-base')+'-'+n+'.json').then(function(r){return r.ok?r.json():null;}).then(function(items){
      if(!items){ b.textContent='لا مزيد'; return; }
      var box=document.getElementById('uniCards');
      var e=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
      items.forEach(function(t){
        var id=t[0],title=t[1],author=t[2],uni=t[3],year=t[4],deg=t[5],lang=t[6],topic=t[7],abs=t[8],src=t[9];
        var w=document.createElement('div');
        w.innerHTML='<article class="card"><div class="ctop"><h4 class="ct"><a href="../thesis.html?id='+encodeURIComponent(id)+'" dir="auto">'+e(title)+'</a></h4>'
          +'<div class="badges">'+(topic?'<span class="b b-topic">'+e(topic)+'</span>':'')+(deg?'<span class="b b-deg">'+e(deg)+'</span>':'')+'<span class="b b-lang">'+e(lang)+'</span></div></div>'
          +'<div class="cm">'+(author?'<span class="a">'+e(author)+'</span>':'')+'<span>'+e(uni)+'</span>'+(year?'<span>'+e(year)+'</span>':'')+'</div>'
          +(abs?'<p class="cab">'+e(abs)+'</p>':'')
          +'<div class="cf"><span class="cs">المصدر: <b>'+e(src)+'</b></span><div class="ca"><a class="mb dl" href="../thesis.html?id='+encodeURIComponent(id)+'">افتح السجل</a></div></div></article>';
        if(w.firstElementChild) box.appendChild(w.firstElementChild);
      });
      if(items.length<${UNI_BATCH}){ b.parentNode.removeChild(b); return; }
      b.setAttribute('data-next', String(Number(n)+1)); b.disabled=false; b.textContent='المزيد';
    }).catch(function(){ b.disabled=false; b.textContent='المزيد'; });
  });
})();
</script>`;
const UNI_ARR = [...UNI_META];
const UNI_INDEX = [];
const UNI_START = secStart('unis');
if (UNI_START >= 0) for (let UI = UNI_START; UI < UNI_ARR.length; UI++) {
  const [name, meta] = UNI_ARR[UI];
  const rows = orderRecords(UNI_RECS.get(name) || []);
  const base = meta.url.replace(/\.html$/, '');
  const fileBase = base.replace(/^uni\//, '');
  const yrs = rows.map(r => Number(r.year)).filter(y => y > 1900).sort((a, b) => a - b);
  const span = yrs.length ? `${yrs[0]}–${yrs[yrs.length - 1]}` : '';
  const batches = Math.max(0, Math.ceil((rows.length - UNI_BATCH) / UNI_BATCH));
  // الصفحة الأولى لكل جامعة كملف — uni1 بيتولّد منه (مش من HTML)
  write(`data/uni/${fileBase}-1.json`, JSON.stringify(rows.slice(0, UNI_BATCH).map(uniTuple)));
  for (let b = 1; b <= batches; b++) {
    const items = rows.slice(UNI_BATCH + (b - 1) * UNI_BATCH, UNI_BATCH + b * UNI_BATCH).map(uniTuple);
    write(`data/uni/${fileBase}-${b + 1}.json`, JSON.stringify(items));
  }
  const first = rows.slice(0, UNI_BATCH);
  const canon = `${BASE}/${encodeURI(meta.url)}`;
  const html = head({
    title: name,
    desc: `${num(rows.length)} رسالة جامعية من ${name} في الفهرست، مع رابط مباشر لكل ملف من مستودع الجامعة.`,
    canonical: canon, rel: '../',
    jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name, inLanguage: 'ar', url: canon, isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: BASE + '/' } }),
  }) + header('../', 'universities.html') + `
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="../index.html">الرئيسية</a><span class="sep">/</span><a href="../universities.html">الجامعات</a><span class="sep">/</span><strong>${esc(name)}</strong></nav>
  <h1>${esc(name)}</h1>
  <p>${num(rows.length)} رسالة جامعية من ${esc(name)} في الفهرست${span ? ` بين ${esc(span)}` : ''}. كل سجل يربطك بملف الرسالة على مستودع الجامعة.</p>
  <div class="meta"><span><b>${num(rows.length)}</b> رسالة</span>${span ? `<span>${esc(span)}</span>` : ''}<span>معروض ${num(first.length)}</span></div>
</div></div>
<main class="wrap">
  <div class="sec cards" id="uniCards">${first.map(uniCard).join('')}</div>
  ${batches ? `<div class="more-wrap"><button class="res-more" id="uniMore" type="button" data-base="${esc(fileBase)}" data-next="2">المزيد</button></div>` : ''}
  <p style="margin-top:26px"><a class="btn bg bsm" href="../universities.html">كل الجامعات</a></p>
</main>
` + footer('../', 'universities.html') + MORE_SCRIPT;
  if (!['غير محددة', 'غير محدد', ''].includes(String(name).trim())) UNI_INDEX.push([name, rows.length, fileBase, span]);
  // صفحات الجامعات بقت صفحة واحدة universities.html بتقرا JSON — مفيش ٢٠٤ ألف ملف HTML
  if (process.env.UNI_HTML === '1') { write(meta.url, html); uniPages++; pageUrls.push([meta.url, '0.6']); }
  if (outOfTime()) sliceExit('unis', UI + 1, UNI_ARR.length);
}
if (UNI_START >= 0) {
  UNI_INDEX.sort((x, y) => y[1] - x[1] || String(x[0]).localeCompare(String(y[0]), 'ar'));
  write('data/uni/index.json', JSON.stringify(UNI_INDEX));
  console.log('data/uni/index.json: ' + UNI_INDEX.length + ' جامعة');
  secDone('unis');
}

mem('topicpages');
/* ---------- إعادة تلبيس صفحات السجلات المكتوبة بإيد (book/article/patent) ---------- */
function rechromeStatic(file, current, rel = '') {
  const fp = path.join(ROOT, file);
  let h = fs.readFileSync(fp, 'utf8');
  const before = h;
  h = h.replace(/<nav class="bbar"[\s\S]*?<\/nav>\s*/g, '');
  h = h.replace(/<footer class="(?:footer|ft)">[\s\S]*?<\/footer>\s*/g, '');
  // كل حاجة قبل <main> هي الهيدر، وكل حاجة بين </main> وأول <script> هي الفوتر — فبنعيد تركيبهم من المصدر
  h = h.replace(/(<body[^>]*>)[\s\S]*?(<main[\s>])/, (m, bodyTag, mainTag) => bodyTag + '\n' + header(rel, current) + '\n' + mainTag);
  h = h.replace(/(<\/main>)[\s\S]*?(<script|<\/body>)/, (m, closeMain, next) => closeMain + '\n' + footerChrome(rel, current) + '\n' + next);
  h = h.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>/g, '');
  if (!/http-equiv="Cache-Control"/.test(h)) {
    h = h.replace(/<meta name="viewport"[^>]*>/, m => m + '\n<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">\n<meta http-equiv="Pragma" content="no-cache">\n<meta http-equiv="Expires" content="0">');
  }
  if (h !== before) fs.writeFileSync(fp, h);
  return h !== before;
}
for (const [f, c] of [['book.html', 'books.html'], ['article.html', 'articles.html'], ['patent.html', 'patents.html']]) {
  try { if (rechromeStatic(f, c)) console.log('rechromed', f); } catch (e) { console.error('rechrome failed', f, e.message); }
}

mem('x-topics-index');
/* ---------- topics index ---------- */
const topicsHtml = head({
  title: 'التخصصات', desc: `تصفح ${num(RECS.length)} رسالة جامعية بالتخصص: ${topics.slice(0, 6).map(t => t.name).join('، ')}.`,
  canonical: `${BASE}/topics.html`, rel: '',
}) + header('', 'topics.html') + `
<main class="wrap page">
  <nav class="crumbs"><a href="index.html">الفهرست</a><span class="sep">/</span><span class="here">التخصصات</span></nav>
  <h1 class="page-title">تصفح حسب التخصص</h1>
  <p class="page-sub">${num(RECS.length)} رسالة موزعة على ${num(topics.length)} تخصصًا، مأخوذة من الكليات والأقسام والتصنيفات الموجودة في المستودعات نفسها.</p>
  <div class="topics big">${topics.map(t => `<a class="topic" href="${t.url}"><div class="symbol" aria-hidden="true">${t.icon}</div><strong>${esc(t.name)}</strong><small>${num(t.count)} رسالة</small></a>`).join('')}</div>
  <div class="section-head" style="margin-top:44px"><div><h2>حسب الجامعة</h2><p>${num(PUB_UNIS)} جامعة ومصدرًا في الفهرست.</p></div><a class="text-link" href="universities.html">كل الجامعات</a></div>
  <div class="topics big">${UNIS.slice(0, 24).map(([u, n]) => { const m = UNI_META.get(u); return `<a class="topic" href="${encodeURI(m.url)}"><div class="symbol" aria-hidden="true">⌂</div><strong>${esc(trim(u, 34))}</strong><small>${num(n)} رسالة</small></a>`; }).join('')}</div>
</main>
` + footer('');
write('topics.html', `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>التخصصات · الفهرست</title><link rel="canonical" href="${BASE}/isced.html"><meta http-equiv="refresh" content="0;url=isced.html"><meta name="robots" content="noindex"></head><body><p><a href="isced.html">تصنيف الموضوعات ISCED-F 2013</a></p></body></html>`);

mem('x-uni-index');
/* ---------- universities index ---------- */
const universitiesHtml = head({
  title: 'الجامعات', desc: `تصفح ${num(RECS.length)} رسالة جامعية حسب الجامعة: ${num(DIRECTORY_UNIS.length)} جامعة في الفهرست.`,
  canonical: `${BASE}/universities.html`, rel: '',
}) + header('', 'universities.html') + `
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><strong>الجامعات</strong></nav>
  <h1>الجامعات</h1>
  <p>${num(DIRECTORY_UNIS.length)} جامعة بأسماء واضحة في الدليل. السجلات التي لا يظهر فيها اسم جامعة واضح تظل متاحة في البحث.</p>
  <div class="meta"><span><b>${num(DIRECTORY_UNIS.length)}</b> جامعة</span><span><b>${num(DIRECTORY_UNIS.reduce((a,[,n])=>a+n,0))}</b> سجل مرتبط</span><span>مرتبة تنازليًا بعدد الرسائل</span></div>
</div></div>
<main class="wrap">
  <form class="search" action="universities.html" method="get" style="max-width:100%;margin-bottom:14px">
    <div class="sf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="q" name="q" type="search" placeholder="ابحث باسم الجامعة…" autocomplete="off"></div>
    <button class="sbtn" type="submit">ابحث</button>
  </form>
  <div class="uni-grid">${DIRECTORY_UNIS.map(([u, n]) => { const m = UNI_META.get(u); return `<a class="uni-card" href="${encodeURI(m.url)}"><span class="uni-name">${esc(u)}</span><span class="uni-count">${num(n)}</span></a>`; }).join('')}</div>
</main>
` + footer('', 'universities.html');
write('universities.html', universitiesHtml);

mem('x-about');
/* ---------- about ---------- */
const aboutHtml = head({
  title: 'عن الفهرست', desc: `عن الفهرست: فهرس مفتوح لـ${num(RECS.length)} رسالة جامعية من ${num(PUB_UNIS)} جامعة، بروابط مباشرة لملفات الرسائل من المصدر، بدون تسجيل أو دفع.`,
  canonical: `${BASE}/about.html`, rel: '',
}) + header('', 'about.html') + `
<div class="phead" style="background:transparent;border:0"><div class="phead-in">
  <nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><strong>عن الفهرست</strong></nav>
  <h1>عن الفهرست</h1>
  <p>فهرس وسيط لا يستضيف ملفات.</p>
</div></div>
<main class="wrap-sm">
  <section class="panel"><h3>ما يوجد في الفهرس</h3>
    <p class="rec-abs">${num(RECS.length)} سجل رسالة جامعية (ماجستير ودكتوراه) من ${num(PUB_UNIS)} جامعة عربية، ${num(LANG_COUNT.ar)} بالعربية و${num(LANG_COUNT.en)} بالإنجليزية. كل سجل فيه العنوان والباحث والمشرف والجامعة والكلية والسنة والدرجة واللغة، ورابط مباشر لملف الرسالة في مستودع جامعتها.</p></section>
  <section class="panel"><h3>من فين جات البيانات</h3>
    <p class="rec-abs">كل السجلات مسحوبة من مستودعات جامعية مفتوحة الوصول عبر بروتوكول OAI-PMH أو واجهة DSpace العامة، ومن فهرس الرسائل العربية القديم اللي كان بيجمع مستودعات تانية. لا توجد ملفات رسائل مستضافة هنا: زرار «تحميل PDF» بيوديك للملف عند الجامعة، والملف هناك على مسؤولية المستودع الأصلي.</p></section>
  <section class="panel"><h3>التخصصات</h3>
    <p class="rec-abs">التقسيم مبني على تصنيف ISCED-F 2013 للأسماء والأكواد الرسمية، ومحسوب من الكليات والأقسام والتصنيفات الموجودة فعلاً في المستودعات. صفحة كل رسالة بتعرض الكلية/القسم زي ما هو مكتوب في المصدر، ولو المصدر مش ذاكره بنسيبها «غير محددة».</p></section>
  <section class="panel"><h3>البحث</h3>
    <p class="rec-abs">البحث بيشتغل في المتصفح نفسه على فهرس مبني مسبقًا، بيفهم التشكيل والهمزات والتاء المربوطة والألف المقصورة، وبيدور في العنوان والموضوعات والباحث والمشرف والجامعة والكلية والسنة، عربي وإنجليزي، من غير تسجيل ولا إعلانات. الفلاتر كلها بتتحفظ في الرابط، فتقدر تشارك نتيجة بحث أو ترجع ليها بعدين.</p></section>
  <div class="fb"><div class="fbi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg></div>
    <div class="fbt"><h3 data-site="callout.title" data-el="site.callout-title" data-el-name="عنوان بلوك الفهارس">الفهرست لا يستضيف الملفات</h3><p data-site="callout.text" data-el="site.callout-text" data-el-name="نص بلوك الفهارس">الملف يُفتح دائماً عند مصدره. بلا تسجيل، بلا إعلانات، وبلا بيع للبيانات.</p></div>
    <div class="fbs"><div class="fb-s"><b>${num(PUB_UNIS)}</b><span>جامعة</span></div><div class="fb-s"><b>${num(FIELDS)}</b><span>مجالًا</span></div><div class="fb-s"><b>5</b><span>عائلات</span></div></div></div>
</main>
` + footer('', 'about.html');
write('about.html', aboutHtml);

/* ---------- contact ---------- */
const contactHtml = head({
  title: 'تواصل', desc: 'تواصل مع الفهرست: بلاغ عن خطأ في البيانات، أو اقتراح مستودع جديد، أو أي ملاحظة.',
  canonical: `${BASE}/contact.html`, rel: '',
}) + header('', 'contact.html') + `
<div class="phead" style="background:transparent;border:0"><div class="phead-in">
  <nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><strong>تواصل</strong></nav>
  <h1>تواصل معنا</h1>
  <p>لأي استفسار أو ملاحظة أو للإبلاغ عن خطأ في بيانات سجل. لا يوجد نموذج تسجيل ولا حساب مستخدم.</p>
</div></div>
<main class="wrap-sm">
  <section class="panel"><h3>البريد الإلكتروني</h3>
    <p style="font-size:15px;line-height:1.9"><a href="mailto:osamafwz@gmail.com?subject=%D8%A7%D9%84%D9%81%D9%87%D8%B1%D8%B3%D8%AA" style="font-family:var(--fm);direction:ltr;display:inline-block">osamafwz@gmail.com</a></p></section>
  <section class="panel"><h3>الإبلاغ عن خطأ في سجل</h3>
    <div class="note-box">عند الإبلاغ عن خطأ في بيانات رسالة أو كتاب أو مقالة أو براءة، يُرجى ذكر <b>رقم السجل</b> أو <b>رابط صفحته</b>، وتوضيح الحقل الخاطئ والقيمة الصحيحة إن أمكن.</div>
    <p style="font-size:13px;line-height:1.8;color:var(--soft);margin-top:10px">لا نستضيف الملفات، وأي طلب يتعلق بالملف نفسه يُوجَّه إلى المستودع أو المكتبة أو الناشر الأصلي.</p></section>
  <div class="fb"><div class="fbi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/></svg></div>
    <div class="fbt"><h3>قبل أن تراسلنا</h3><p>تأكد من وجود الرابط في الفهرس، وأن المشكلة في البيانات وليست في الملف الأصلي عند المستودع.</p></div>
    <div class="fbs"><div class="fb-s"><b>٢٤–٤٨</b><span>ساعة رد</span></div><div class="fb-s"><b>بريد</b><span>واحد فقط</span></div></div></div>
</main>
` + footer('', 'contact.html');
write('contact.html', contactHtml);

/* ---------- 404 ---------- */
const notFound = head({
  title: 'الصفحة غير موجودة', desc: 'الصفحة اللي بتدور عليها مش موجودة في الفهرست.',
  canonical: `${BASE}/404.html`, rel: '',
  extra: `<base href="${BASE}/">`,
}) + header('', '') + `
<main class="wrap-sm">
  <div class="empty" style="margin-top:30px">
    <div class="err-code">404</div>
    <h3>هذا الرابط غير موجود</h3>
    <p>قد يكون الرابط قديمًا أو مكتوبًا بشكل غير صحيح. يمكنك البدء من أحد البدائل التالية:</p>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px">
      <a class="btn bp" href="index.html">الصفحة الرئيسية</a>
      <a class="btn bg" href="isced.html">التخصصات</a>
      <a class="btn bg" href="universities.html">الجامعات</a>
      <a class="btn bg" href="theses.html">الرسائل العلمية</a>
    </div>
  </div>
  <div class="fb" style="margin-top:26px">
    <div class="fbi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01"/></svg></div>
    <div class="fbt"><h3>هل كنت تبحث عن سجل؟</h3><p>استخدم خانة البحث في الصفحة الرئيسية، أو تصفح العائلات الخمس من شريط التنقل بالأعلى.</p></div>
    <div class="fbs"><div class="fb-s"><b>5</b><span>عائلات</span></div><div class="fb-s"><b>${num(FIELDS)}</b><span>مجالًا</span></div><div class="fb-s"><b>${num(PUB_UNIS)}</b><span>جامعة</span></div></div>
  </div>
</main>
` + footer('');
write('404.html', notFound);

/* ---------- search index (staging → تحقق → promote) ---------- */
const PAGES_ONLY = process.argv.includes('--pages-only');

let sd = null;
if (!PAGES_ONLY) {
// الفهرس بيتولد في مجلد staging بالكامل، ومايتلمسش المنشور غير بعد ما يتحقق.
const SEARCH = path.join(ROOT, 'search');
const STAGE_ROOT = path.join(ROOT, 'search.staging');
const STAGE = path.join(STAGE_ROOT, 'search');   // عشان cards-index.py يلاقي docs وmanifest في نفس الشكل
fs.rmSync(STAGE_ROOT, { recursive: true, force: true });   // الـstaging بس — المنشور زي ما هو

const sdOut = execFileSync(process.execPath, [path.join(ROOT, 'build/search-index.mjs'), '--out', 'search.staging/search', '--manifest'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
const sdLine = String(sdOut).split('\n').find(l => l.startsWith('##SEARCH-INDEX## '));
if (!sdLine) { console.error('فشل بناء فهرس البحث — مفيش ملخص من search-index.mjs'); process.exit(1); }
const sd = JSON.parse(sdLine.slice('##SEARCH-INDEX## '.length));

const manifest = {
  count: sd.records, built: BUILD_DATE, docShards: 512, keys: sd.keys, split: sd.split,
  topics: topics.map(t => ({ name: t.name, slug: t.slug, count: t.count })),
  unis: UNIS.map(([name, count]) => [name, count, encodeURI(UNI_META.get(name).url)]),
  years: YEARS,
  stats: { tokens: sd.tokens, indexBytes: sd.indexBytes, docBytes: sd.docBytes, maxShard: sd.maxShard, maxKey: sd.maxKey },
};
fs.writeFileSync(path.join(STAGE, 'manifest.json'), JSON.stringify(manifest));

// الكروت من وثائق الـstaging (cards-index.py بياخد جذره من مكانه، فبنشغّله من نسخة جوه الـstaging)
fs.mkdirSync(path.join(STAGE_ROOT, 'build'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'build/cards-index.py'), path.join(STAGE_ROOT, 'build/cards-index.py'));
execFileSync('python3', [path.join(STAGE_ROOT, 'build/cards-index.py')], { stdio: 'inherit' });

// تحقق نهائي قبل أي مسح
execFileSync(process.execPath, [path.join(ROOT, 'build/search-index.mjs'), '--verify', '--out', 'search.staging/search'], { stdio: 'inherit' });

// promote: نقل للجديد مكان القديم، ولو أي نقلة فشلت بنرجّع القديم ونقف
const moves = ['idx', 'docs', 'cards', 'manifest.json'];
const done = [];
try {
  for (const name of moves) {
    const src = path.join(STAGE, name), dst = path.join(SEARCH, name), bak = path.join(STAGE, '.old-' + name);
    if (!fs.existsSync(src)) throw new Error('ناقص في staging: ' + name);
    if (fs.existsSync(dst)) fs.renameSync(dst, bak);
    fs.renameSync(src, dst);
    done.push([dst, bak]);
  }
} catch (e) {
  for (const [dst, bak] of done.reverse()) {
    try { fs.rmSync(dst, { recursive: true, force: true }); if (fs.existsSync(bak)) fs.renameSync(bak, dst); } catch {}
  }
  console.error('فشل الـpromote — النسخة القديمة رجعت مكانها: ' + e.message);
  process.exit(1);
}
fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
console.log('search: ' + sd.records + ' سجل · ' + sd.keys.length + ' شظية فهرس · ' + sd.docFiles + ' شظية وثائق');
} else {
  console.log('--pages-only: الصفحات والعدّادات خلصت. الفهرس بيتعمل بأوامر منفصلة:');
  console.log('  node build/search-index.mjs --out search.staging/search --manifest');
  console.log('  mkdir -p search.staging/build && cp build/cards-index.py search.staging/build/ && python3 search.staging/build/cards-index.py');
  console.log('  node build/search-index.mjs --verify --out search.staging/search');
  console.log('  node build/search-index.mjs --promote --from search.staging/search');
}

mem('pre-isced');
/* ---------- صفحات تصنيف ISCED-F 2013 ---------- */
try {
  const ISCED = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'isced.json'), 'utf8'));
  const B = ISCED.taxonomy.broad, N = ISCED.taxonomy.narrow, D = ISCED.taxonomy.detail;
  const by = { theses: ISCED.counts.theses.by_code, books: ISCED.counts.books.by_code, articles: ISCED.counts.articles.by_code };
  const exact = code => (by.theses[code] || 0) + (by.books[code] || 0) + (by.articles[code] || 0);
  const prefix = pre => {
    let t = 0, b = 0, a = 0;
    for (const [c, n] of Object.entries(by.theses)) if (c && c.startsWith(pre)) t += n;
    for (const [c, n] of Object.entries(by.books)) if (c && c.startsWith(pre)) b += n;
    for (const [c, n] of Object.entries(by.articles)) if (c && c.startsWith(pre)) a += n;
    return { t, b, a, total: t + b + a };
  };
  const UN = { t: by.theses[''] || 0, b: by.books[''] || 0, a: by.articles[''] || 0 };
  const nameOf = c => B[c] || N[c] || D[c] || c;
  const parentOf = c => c.length >= 4 ? c.slice(0, 3) : c.length === 3 ? c.slice(0, 2) : '';
  // الأكواد اللي ليها صفحة مولّدة فعلًا (عشان الكود اللي مالوش صفحة يودّي على الكتب مفلتر)
  const PAGE_CODES = new Set([...Object.keys(B), ...Object.keys(N), ...Object.keys(D), 'unc']);
  const cellLabel = (c, name, base, s) => {
    const lab = `<code>${c}</code> ${esc(name)}`;
    if (s.total === 0) return `<span class="isced-zero">${lab}</span> <span class="badge-empty">لا سجلات بعد</span>`;
    const href = PAGE_CODES.has(c) ? base + c + '.html' : `${BASE}/books.html?isced=${c}`;
    return `<a href="${href}">${lab}</a>`;
  };
  const KN = { theses: 'الرسائل', books: 'الكتب', articles: 'المقالات' };
  const ncell = (code, n, kind, extra = '') => {
    if (!n) return `<td${extra}>${num(n)}</td>`;
    return `<td${extra}><a class="isced-num-link" href="${BASE}/${kind}.html?isced=${code}" title="اعرض ${KN[kind]} تحت ${code}">${num(n)}</a></td>`;
  };
  const rowLine = (c, name, base = 'isced/', cls = '') => {
    const s = prefix(c);
    const lvl = c.length >= 4 ? 'isced-leaf' : c.length === 3 ? 'isced-child' : 'isced-broad';
    const cl = cls || lvl;
    return `<tr class="${cl}${s.total === 0 ? ' isced-empty-row' : ''}"><td>${cellLabel(c, name, base, s)}</td>${ncell(c, s.t, 'theses')}${ncell(c, s.b, 'books')}${ncell(c, s.a, 'articles')}<td><b>${num(s.total)}</b></td></tr>`;
  };
  const tableHead = '<tr><th>المجال والكود</th><th>رسائل</th><th>كتب</th><th>مقالات</th><th>الإجمالي</th></tr>';
  const idx = Object.keys(B).sort().map(b => {
    const s = prefix(b);
    const kids = Object.keys(N).filter(n => n.startsWith(b));
    return `<tr class="isced-broad${s.total === 0 ? ' isced-empty-row' : ''}"><td>${cellLabel(b, B[b], 'isced/', s)}</td>${ncell(b, s.t, 'theses')}${ncell(b, s.b, 'books')}${ncell(b, s.a, 'articles')}<td><b>${num(s.total)}</b></td></tr>`
      + kids.map(n => rowLine(n, N[n], 'isced/', 'isced-child')).join('');
  }).join('');
  const unTotal = UN.t + UN.b + UN.a;
  const idxHtml = head({
    title: 'تصنيف الموضوعات ISCED-F 2013',
    desc: 'تصنيف موضوعات الفهرست على التصنيف الدولي لمجالات التعليم ISCED-F 2013 بالأسماء والأكواد العربية الرسمية، مع عدد السجلات في كل مجال.',
    canonical: BASE + '/isced.html', rel: '',
    extra: `<link rel="stylesheet" href="assets/css/isced.css?v=${ASSET_V}">` + `<script type="module" src="assets/js/isced-links.js?v=${ASSET_V}"></script>`,
    jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'تصنيف الموضوعات ISCED-F 2013', url: BASE + '/isced.html', inLanguage: 'ar', isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: BASE + '/' } }),
  }) + header('', 'isced.html') + `
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><strong>التصنيف الأكاديمي</strong></nav>
  <h1>التصنيف الأكاديمي ISCED-F 2013</h1>
  <p>الأسماء والأكواد من التصنيف الدولي لمجالات التعليم والتدريب ISCED-F 2013 (الترجمة العربية الرسمية). كل رقم محسوب من السجلات نفسها.</p>
  <div class="meta"><span><b>${num(Object.keys(B).length)}</b> مجالًا عامًا</span><span><b>${num(ISCED.counts.theses.total)}</b> رسالة</span><span>جدول كامل بالفروع</span></div>
</div></div>
<main class="wrap">
  <div class="sh"><div><span class="sk">جدول التصنيف</span><div class="st">المجالات العامة وفروعها</div></div><a class="va" href="isced/unc.html">صفحة غير مصنّف</a></div>
  <div class="tbl-wrap"><table><thead>${tableHead}</thead><tbody>${idx}
  <tr class="isced-unc"><td><a href="isced/unc.html">غير مصنّف</a></td>${ncell('unc', UN.t, 'theses', ' class="num"')}${ncell('unc', UN.b, 'books', ' class="num"')}${ncell('unc', UN.a, 'articles', ' class="num"')}<td class="num"><b>${num(unTotal)}</b></td></tr>
  </tbody></table></div>
</main>
` + footer('', 'isced.html');
  write('isced.html', idxHtml);
  const page = (code, name, kind) => {
    const s = code === 'unc' ? { t: UN.t, b: UN.b, a: UN.a, total: unTotal } : prefix(code);
    const kids = kind === 'b' ? Object.keys(N).filter(n => n.startsWith(code) && n !== code)
      : kind === 'n' ? Object.keys(D).filter(d => d.startsWith(code)) : [];
    const kidsTable = kids.length
      ? `<table><thead>${tableHead}</thead><tbody>${kids.map(k => rowLine(k, kind === 'b' ? N[k] : D[k], '')).join('')}</tbody></table>`
      : '';
    const empty = s.total === 0;
    let nearest = parentOf(code);
    while (nearest && prefix(nearest) === 0) nearest = parentOf(nearest);
    if (!nearest) {
      let bestN = -1;
      for (const b of Object.keys(B).sort()) { const n = prefix(b); if (n > bestN) { bestN = n; nearest = b; } }
    }
    const sibCodes = Object.keys(N).concat(Object.keys(D)).filter(k => k.length === code.length && parentOf(k) === parentOf(code) && k !== code && prefix(k) > 0).slice(0, 3);
    const emptyBlock = empty ? `<div class="empty-state">
    <h2>لا توجد سجلات بعد تحت هذا التصنيف</h2>
    <p>التصنيف <code>${code}</code> ${esc(name)} موجود في التصنيف الدولي، لكن لا توجد بعد رسائل ولا كتب ولا مقالات مصنّفة تحته في الفهرست.</p>
    <div class="es-actions">
      <a class="es-btn primary" href="${nearest}.html">أقرب تصنيف فيه سجلات: <code>${nearest}</code> ${esc(nameOf(nearest))}</a>
      <a class="es-btn" href="../isced.html">العودة إلى التصنيف الأكاديمي</a>
    </div>
    ${sibCodes.length ? `<div class="es-chips">${sibCodes.map(k => `<a href="${k}.html"><code>${k}</code> ${esc(nameOf(k))}</a>`).join('')}</div>` : ''}
    <form class="es-search" action="../index.html" method="get" role="search">
      <input type="search" name="q" placeholder="ابحث في كل سجلات الفهرست…" aria-label="ابحث في كل سجلات الفهرست">
      <button type="submit">ابحث</button>
    </form>
  </div>` : '';
    const hasList = !empty;
    const listBlock = hasList
      ? `<div class="sh"><div><span class="sk">سجلات المجال</span><div class="st">من الرسائل والكتب والمقالات</div></div><span class="va">المعروض <span id="isced-shown">…</span></span></div><ol class="isced-list" id="isced-list"></ol><div class="more-wrap"><button class="res-more" id="isced-more" type="button" style="display:none">المزيد</button></div>`
      : '';
    const html = head({
      title: `${code} ${name}`,
      desc: `${code} ${name} — ${num(s.total)} سجل في الفهرست (${num(s.t)} رسالة، ${num(s.b)} كتاب، ${num(s.a)} مقالة) حسب تصنيف ISCED-F 2013.`,
      canonical: BASE + '/isced/' + code + '.html', rel: '../',
      jsonld: JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${code} ${name}`, url: BASE + '/isced/' + code + '.html', inLanguage: 'ar', numberOfItems: s.total, isPartOf: { '@type': 'WebSite', name: 'الفهرست', url: BASE + '/' } }),
      extra: `<link rel="stylesheet" href="../assets/css/isced.css?v=${ASSET_V}">` + (hasList ? `<script type="module" src="../assets/js/iscedlist.js?v=${ASSET_V}"></script>` : '') + `<script type="module" src="../assets/js/isced-links.js?v=${ASSET_V}"></script>`,
    }) + header('../', 'isced.html') + `
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="../index.html">الرئيسية</a><span class="sep">/</span><a href="../isced.html">التصنيف الأكاديمي</a><span class="sep">/</span><strong>${code} ${esc(name)}</strong></nav>
  <h1><code>${code}</code> ${esc(name)}</h1>
  <p>${empty ? 'لا توجد بعد سجلات مصنّفة تحت هذا المجال. هذا أقرب تصنيف فيه سجلات.' : `${num(s.total)} سجل في الفهرست تحت هذا المجال: ${num(s.t)} رسالة · ${num(s.b)} كتاب · ${num(s.a)} مقالة.`}</p>
  <div class="meta"><span><b>${num(s.total)}</b> سجل</span><span><b>${num(s.t)}</b> رسالة</span><span><b>${num(s.b)}</b> كتاب</span><span><b>${num(s.a)}</b> مقالة</span></div>
</div></div>
<main class="wrap" data-code="${code}">
  ${empty ? emptyBlock : `<form class="isced-search" action="../index.html" method="get" role="search"><input type="search" name="q" placeholder="ابحث في الفهرست…" aria-label="ابحث في الفهرست"><button type="submit">ابحث</button></form>
  <div class="isced-links">${s.b ? `<a href="../books.html?isced=${code}">تصفّح الكتب (${num(s.b)})</a>` : ''}${s.a ? `<a href="../articles.html?isced=${code}">تصفّح المقالات (${num(s.a)})</a>` : ''}</div>`}
  ${kidsTable ? `<div class="sh"><div><span class="sk">فروع المجال</span><div class="st">الفروع المباشرة</div></div><a class="va" href="../isced.html">كل التصنيف</a></div><div class="tbl-wrap">${kidsTable}</div>` : ''}
  ${listBlock}
</main>
` + footer('../', 'isced.html');
    write('isced/' + code + '.html', html);
  };
  const ICODES = [...Object.keys(B).sort().map(c => ['b', c]), ...Object.keys(N).map(c => ['n', c]), ...Object.keys(D).map(c => ['d', c])];
  const ISCED_START = secStart('isced');
  const NAMES = { b: B, n: N, d: D };
  if (ISCED_START >= 0) {
    for (let II = ISCED_START; II < ICODES.length; II++) {
      const [kind, code] = ICODES[II];
      page(code, NAMES[kind][code], kind);
      if (outOfTime()) sliceExit('isced', II + 1, ICODES.length);
    }
    secDone('isced');
  }
  page('unc', 'غير مصنّف', 'd');
} catch (e) { console.error('isced pages failed', e.message); }

/* ---------- .gz لكل ملف JSON بيقراه الموقع (الصفحات بتطلب .gz الأول وبترجع لـ.json) ---------- */
try { execFileSync('python3', [path.join(ROOT, 'build', 'gz-data.py')], { stdio: 'inherit' }); }
catch (e) { console.error('gz-data فشل: ' + e.message); }

/* ---------- robots (sitemap files are written by build/sitemap.mjs) ---------- */
fs.writeFileSync(path.join(ROOT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);

console.log(JSON.stringify({
  records: RECS.length, theses: thesisCount, topics: topics.length, topicPages, uniPages, universities: PUB_UNIS,
  ...(sd ? {
    idxFiles: sd.keys.length, splits: sd.split.length, idxMB: +(sd.indexBytes / 1048576).toFixed(1),
    maxShardKB: +(sd.maxShard / 1024).toFixed(0), maxKey: sd.maxKey,
    docMB: +(sd.docBytes / 1048576).toFixed(1), tokens: sd.tokens,
  } : {}),
}, null, 1));

// stats.json اتكتب مبكرًا في writeStats() قبل توليد الصفحات (انظر أعلى)

// ── elements.json: كل عنصر ظاهر ليه data-el، بمعرّفه واسمه العربي ونصه ──
try {
  const pages = ['index.html', 'theses.html', 'books.html', 'articles.html', 'patents.html', 'magazines.html'];
  const seen = new Map();
  for (const pg of pages) {
    let html = '';
    try { html = fs.readFileSync(path.join(ROOT, pg), 'utf8'); } catch { continue; }
    const re = /<([a-z0-9]+)([^>]*?)data-el="([^"]+)"([^>]*?)>/gi;
    let m;
    while ((m = re.exec(html))) {
      const attrs = m[2] + m[4];
      const id = m[3];
      const nameM = /data-el-name="([^"]*)"/.exec(attrs);
      const dataM = /data-data="1"/.test(attrs);
      const phM = /data-site-ph="([^"]*)"/.test(attrs);
      const textM = /data-site="([^"]*)"/.exec(attrs);
      if (seen.has(id)) continue;
      seen.set(id, {
        id,
        name: nameM ? nameM[1] : id,
        page: pg,
        tag: m[1].toLowerCase(),
        editable: !dataM,
        data: !!dataM,
        placeholder: phM,
        siteKey: textM ? textM[1] : null
      });
    }
  }
  fs.writeFileSync(path.join(ROOT, 'elements.json'), JSON.stringify({ generated: new Date().toISOString(), elements: [...seen.values()] }, null, 1));
  console.log('elements.json: ' + seen.size + ' عنصر');
  mem('end');
} catch (e) { console.error('elements.json failed', e.message); }

/* ---------- حاجز الشاردات: آخر خطوة — لو شارد كتب ناقص أو مش متتبَّع، البناء يفشل ---------- */
try {
  execFileSync('node', [path.join(ROOT, 'build', 'verify-shards.mjs')], { stdio: 'inherit' });
} catch (e) {
  console.error('BUILD FAILED: شاردات الكتب ناقصة — مش هننشر موقع بصفحات كتب مكسورة.');
  process.exit(1);
}
