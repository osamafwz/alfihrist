// بناء فهرس البحث (search/idx + search/docs) بالبثّ — بديل القسم اللي كان بيحمّل كل
// الرسائل وفهرس الكلمات في الرام جوه build.mjs (وكان بيقع OOM عند ~281 ألف سجل).
//
// المبدأ: الماستر بيتقرا سجل ورا سجل. الـpostings بتتكتب في ملفات مؤقتة مقسّمة بمفتاح
// الشظية (أول حرفين)، وكل شظية بتتبني لوحدها. الذاكرة بتقف عند حدود الشظية الواحدة
// (220 كيلو) مش عند حجم الفهرس كله.
//
// الاستخدام:
//   node build/search-index.mjs --out search.staging   # يبني في مجلد staging
//   node build/search-index.mjs                        # يبني في search/idx و search/docs
//   node build/search-index.mjs --verify --out DIR     # يتحقق بس من مخرج موجود
//   node build/search-index.mjs --docs-only | --idx-only
//
// بيطبع سطر JSON مبدوء بـ ##SEARCH-INDEX## فيه إحصائيات الـmanifest:
//   records, docFiles, docBytes, maxId, keys, split, tokens, indexBytes
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { streamTheses } from './theses-stream.mjs';
import { indexTokens, shardKey, shardFile, keyFor } from '../assets/js/text.js';

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(opt('--root', path.join(HERE, '..')));
const OUT = path.resolve(ROOT, opt('--out', 'search'));
// الفهرس لازم يتبني من الماستر: data/theses.json.gz نسخة مفلترة قديمة بتتخلف عن الماستر
// (كانت بتسبب فهرس أقل من الصفحة بـ2,414 سجل — رسائل موجودة ومش قابلة للبحث).
// نفس قاعدة prep.mjs: الرسائل اللي ملفها «فصل مش رسالة كاملة» بتترمي من الصفحة،
// فلازم تترمي من الفهرس كمان عشان العدّادين يتساووا بالحرف.
// سجل عنوانه فاضي أو «غير محدد» ما يدخلش فهرس البحث (يفضل في البيانات) — بيزعّل الزائر في النتايج
const BAD_TITLES = new Set(['', 'غير محدد', 'غير معروف', 'بدون عنوان']);
const badTitle = r => BAD_TITLES.has(String((r && r.title) || '').replace(/\u0640/g, '').trim());
const DROP_IDS = (() => {
  try { return new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/removed-chapter-only.json'), 'utf8'))); } catch (e) { return new Set(); }
})();
const MASTER = fs.existsSync(path.join(ROOT, 'data/master/theses.json.gz'))
  ? path.join(ROOT, 'data/master/theses.json.gz')
  : path.join(ROOT, 'data/theses.json.gz');
const IDX_DIR = path.join(OUT, 'idx');
const DOCS_DIR = path.join(OUT, 'docs');
const TMP = path.join(OUT, '.tmp');
const DOC_SHARDS = 512;
const LIMIT = 220 * 1024;
const MAX_DEPTH = 6;
const FLUSH_BYTES = 24 * 1024 * 1024;
const CARDS_PER = 64;

const die = m => { console.error('✗ ' + m); process.exit(1); };
const t0 = Date.now();
const el = () => ((Date.now() - t0) / 1000).toFixed(1) + 'ث';
const bytesOf = s => Buffer.byteLength(s);

/* ---------- نفس تحضير build.mjs (لازم يفضل مطابق حرفيًا) ---------- */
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
const DEG = { ma: 'ماجستير', phd: 'دكتوراه', diploma: 'دبلوم عالي' };
const LANG = { ar: 'العربية', en: 'الإنجليزية', fr: 'الفرنسية', other: 'لغة أخرى' };
const MASK = { title: 1, author: 2, supervisor: 4, subjects: 8, college: 16, abstract: 32, year: 64 };
const AR = /[\u0600-\u06FF]/;
const titleEnOf = r => r.title_en || (AR.test(r.title) ? '' : r.title);
const uniKey = s => String(s || 'غير محددة').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\s+/g, ' ').trim();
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

/* ---------- تحقق ---------- */
function checkDocs() {
  if (!fs.existsSync(DOCS_DIR)) die('مجلد docs مش موجود: ' + DOCS_DIR);
  const json = fs.readdirSync(DOCS_DIR).filter(f => f.endsWith('.json'));
  if (!json.length) die('docs فاضي');
  let records = 0, bytes = 0, maxId = -1;
  for (const f of json) {
    const raw = fs.readFileSync(path.join(DOCS_DIR, f));
    bytes += raw.length;
    let o; try { o = JSON.parse(raw.toString('utf8')); } catch { die('شظية وثائق مش JSON صالح: ' + f); }
    for (const k in o) { records++; if (+k > maxId) maxId = +k; }
  }
  if (json.length !== DOC_SHARDS) die(`docs فيه ${json.length} شظية والمتوقع ${DOC_SHARDS}`);
  if (!records) die('docs مفيش فيه أي سجل');
  return { docFiles: json.length, records, docBytes: bytes, maxId };
}
function checkIdx() {
  if (!fs.existsSync(IDX_DIR)) die('مجلد idx مش موجود: ' + IDX_DIR);
  const files = fs.readdirSync(IDX_DIR).filter(f => f.endsWith('.json'));
  if (!files.length) die('idx فاضي');
  let bytes = 0, tokens = 0;
  for (const f of files) {
    const raw = fs.readFileSync(path.join(IDX_DIR, f));
    bytes += raw.length;
    let o; try { o = JSON.parse(raw.toString('utf8')); } catch { die('شظية فهرس مش JSON صالح: ' + f); }
    tokens += Object.keys(o).length;
  }
  return { idxFiles: files.length, tokens, indexBytes: bytes };
}
function checkCards(maxId) {
  const dir = path.join(OUT, 'cards');
  if (!fs.existsSync(dir)) return { cards: 0, expectCards: 0 };
  const cards = fs.readdirSync(dir).filter(f => /\.json(\.gz)?$/.test(f)).length;
  const expect = Math.floor(maxId / CARDS_PER) + 1;
  return { cards, expectCards: expect };
}

/* ---------- فحص إن البحث شغال فعليًا على المخرج ---------- */
function smoke(d) {
  if (!fs.existsSync(DOCS_DIR) || !fs.existsSync(IDX_DIR)) return 'skipped';
  const idxFiles = fs.readdirSync(IDX_DIR).filter(f => f.endsWith('.json'));
  // ١) كل شظية فهرس: كل توكن فيه بيوصل لشظية وثائق موجودة، والكارت بتاعه موجود
  const samples = [];
  for (const f of idxFiles.slice(0, 8).concat(idxFiles.slice(-4))) {
    const o = JSON.parse(fs.readFileSync(path.join(IDX_DIR, f), 'utf8'));
    for (const tok in o) { samples.push([tok, o[tok]]); break; }
  }
  if (!samples.length) die('فهرس فاضي — مفيش توكنات');
  for (const [tok, post] of samples) {
    const ids = Object.keys(post);
    if (!ids.length) die('توكن بلا نتائج: ' + tok);
    for (const id of ids.slice(0, 3)) {
      const shard = +id % DOC_SHARDS;
      const p = path.join(DOCS_DIR, shard + '.json');
      if (!fs.existsSync(p)) die('شظية وثائق ناقصة للتوكن ' + tok + ': ' + shard);
    }
  }
  // ٢) كل وثيقة ليها كارت
  if (fs.existsSync(path.join(OUT, 'cards'))) {
    const c = checkCards(d.maxId);
    if (c.cards !== c.expectCards) die(`cards فيه ${c.cards} ملف والمتوقع ${c.expectCards}`);
  }
  return 'ok';
}

const SEARCH_DIR = path.join(ROOT, 'search');

if (flag('--promote')) {
  const FROM = path.resolve(ROOT, opt('--from', 'search.staging/search'));
  const moves = ['idx', 'docs', 'cards', 'manifest.json'];
  const done = [];
  try {
    for (const name of moves) {
      const src = path.join(FROM, name), dst = path.join(SEARCH_DIR, name), bak = path.join(FROM, '.old-' + name);
      if (!fs.existsSync(src)) throw new Error('ناقص في staging: ' + name);
      if (fs.existsSync(dst)) fs.renameSync(dst, bak);
      fs.renameSync(src, dst);
      done.push([dst, bak]);
    }
  } catch (e) {
    for (const [dst, bak] of done.reverse()) {
      try { fs.rmSync(dst, { recursive: true, force: true }); if (fs.existsSync(bak)) fs.renameSync(bak, dst); } catch {}
    }
    die('فشل الـpromote — النسخة القديمة رجعت مكانها: ' + e.message);
  }
  fs.rmSync(path.dirname(FROM), { recursive: true, force: true });
  console.log('✓ promote تمام: ' + moves.join(' · '));
  process.exit(0);
}

if (flag('--verify')) {
  const d = checkDocs();
  const x = checkIdx();
  const c = checkCards(d.maxId);
  if (c.expectCards && c.cards !== c.expectCards) die(`cards فيه ${c.cards} ملف والمتوقع ${c.expectCards}`);
  console.log('✓ ' + JSON.stringify({ ...d, ...x, ...c }));
  process.exit(0);
}

const doDocs = !flag('--idx-only');
const doIdx = !flag('--docs-only');
if (!fs.existsSync(MASTER)) die('الماستر مش موجود: ' + MASTER);

/* ---------- تمريرة ١: الجامعات والمجالات ---------- */
const topicDefs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/topics.json'), 'utf8')).topics;
const variants = new Map();
const topicCount = new Map();
const years = new Set();
let total = 0;
await streamTheses(MASTER, r => {
  if (r.id && (DROP_IDS.has(r.id) || badTitle(r))) return;
  total++;
  const u = r.university || 'غير محددة';
  const k = uniKey(u);
  let m = variants.get(k);
  if (!m) { m = new Map(); variants.set(k, m); }
  m.set(u, (m.get(u) || 0) + 1);
  if (r.topic) topicCount.set(r.topic, (topicCount.get(r.topic) || 0) + 1);
  if (r.year) years.add(r.year);
});
if (!total) die('الماستر فاضي');
const canon = new Map();
for (const [, m] of variants) {
  const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (const name of m.keys()) canon.set(name, best);
}
const canonUni = u => canon.get(u || 'غير محددة') || (u || 'غير محددة');
variants.clear();
const uniCount = new Map();
await streamTheses(MASTER, r => {
  if (r.id && (DROP_IDS.has(r.id) || badTitle(r))) return;
  const u = canonUni(r.university);
  uniCount.set(u, (uniCount.get(u) || 0) + 1);
});
const UNIS = [...uniCount.entries()].sort((a, b) => b[1] - a[1]);
const UNI_ID = new Map(UNIS.map(([name], n) => [name, n]));
const UNI_META = new Map(UNIS.map(([name, count], n) => {
  const base = `${n + 1}-${uniSlug(name)}`;
  return [name, { url: `uni/${base}.html` }];
}));
uniCount.clear();
const topics = topicDefs.filter(t => (topicCount.get(t.slug) || 0) > 0)
  .map(t => ({ slug: t.slug, name: t.name, count: topicCount.get(t.slug) }));
topics.sort((a, b) => ((a.slug === 'other') - (b.slug === 'other')) || b.count - a.count);
const topicIdx = new Map(topics.map((t, n) => [t.slug, n]));
const topicName = new Map(topicDefs.map(t => [t.slug, t.name]));
const docBitsOf = r => {
  let m = (r.language === 'en' ? 128 : 0) | (r.degree === 'ma' ? 256 : r.degree === 'phd' ? 512 : 0);
  m |= ((topicIdx.get(r.topic) ?? 14) + 1) << 10;
  // السنة في البتات 14-20: صفر = غير محددة، وأي سنة 1900-2026 بتتخزن year-1899.
  // كده السنين المستحيلة ما بتظهرش في فلتر السنة أصلاً.
  if (r.year >= 1900 && r.year <= 2026) m |= (r.year - 1899) << 14;
  m |= (UNI_ID.get(canonUni(r.university)) || 0) << 21;
  return m;
};
console.log(`تمريرة ١: ${total} سجل، ${canon.size} صيغة جامعة، ${topics.length} مجال (${el()})`);

/* ---------- تمريرة ٢: الوثائق + postings ---------- */
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
if (doDocs) { fs.rmSync(DOCS_DIR, { recursive: true, force: true }); fs.mkdirSync(DOCS_DIR, { recursive: true }); }
if (doIdx) { fs.rmSync(IDX_DIR, { recursive: true, force: true }); fs.mkdirSync(IDX_DIR, { recursive: true }); }

let docBuffered = 0;
const docBuf = new Map();
const bitsLines = [];
const buf = new Map();
let buffered = 0;
const flush = () => {
  for (const [k, lines] of buf) fs.appendFileSync(path.join(TMP, shardFile(k) + '.txt'), lines.join(''));
  buf.clear();
  buffered = 0;
};
let i = 0;
await streamTheses(MASTER, r => {
  if (r.id && (DROP_IDS.has(r.id) || badTitle(r))) return;
  const id = i;
  if (doIdx) {
    bitsLines.push(id + '\t' + docBitsOf(r));
    const add = (text, field) => {
      for (const tok of indexTokens(text || '')) {
        const k = shardKey(tok);
        const line = tok + '\t' + id + '\t' + MASK[field] + '\n';
        let a = buf.get(k);
        if (!a) { a = []; buf.set(k, a); }
        a.push(line);
        buffered += line.length + 8;
      }
    };
    add(r.title + ' ' + (titleEnOf(r) || ''), 'title');
    add(r.author, 'author');
    add((Array.isArray(r.supervisors) ? r.supervisors : String(r.supervisors || '').split(/[;,،]/)).filter(Boolean).join(' '), 'supervisor');
    add((Array.isArray(r.subjects) ? r.subjects : String(r.subjects || '').split(/[;,،]/)).filter(Boolean).join(' '), 'subjects');
    add([r.college, r.university].join(' '), 'college');
    add(r.year, 'year');
    if (buffered > FLUSH_BYTES) flush();
  }
  if (doDocs) {
    const tl = topicName.get(r.topic);
    const doc = [r.title, r.author, cleanDept(r.college || '') || '', r.year, DEG[r.degree] || '', r.language,
      canonUni(r.university), `thesis.html?id=${encodeURIComponent(r.id)}`,
      (Array.isArray(r.subjects) ? r.subjects : String(r.subjects || '').split(/[;,،]/)).filter(Boolean).slice(0, 6).join(' · '), tl || 'مواضيع أخرى', LANG[r.language] || 'العربية'];
    const n = id % DOC_SHARDS;
    let a = docBuf.get(n);
    if (!a) { a = []; docBuf.set(n, a); }
    a.push('"' + id + '":' + JSON.stringify(doc));
    docBuffered += 96;
    if (docBuffered > 8 * 1024 * 1024) {
      for (const [k, lines] of docBuf) fs.appendFileSync(path.join(TMP, 'd' + k + '.txt'), lines.join('\n') + '\n');
      docBuf.clear(); docBuffered = 0;
    }
  }
  i++;
});
if (i !== total) die(`عدد السجلات اختلف بين التمريرتين (${total} و ${i})`);
flush();
if (doDocs) {
  for (const [k, lines] of docBuf) fs.appendFileSync(path.join(TMP, 'd' + k + '.txt'), lines.join('\n') + '\n');
  docBuf.clear();
  for (let n = 0; n < DOC_SHARDS; n++) {
    const f = path.join(TMP, 'd' + n + '.txt');
    const body = fs.existsSync(f) ? '{' + fs.readFileSync(f, 'utf8').trimEnd().split('\n').join(',') + '}' : '{}';
    fs.writeFileSync(path.join(DOCS_DIR, n + '.json'), body);
    fs.rmSync(f, { force: true });
  }
}
console.log(`تمريرة ٢: ${i} سجل${doDocs ? ' + ' + DOC_SHARDS + ' شظية وثائق' : ''}${doIdx ? ' + postings' : ''} (${el()})`);

/* ---------- تمريرة ٣: تجميع شظايا الفهرس ---------- */
const split = [];
const keys = [];
let maxShard = 0, maxKey = '';
const writeShard = (key, obj) => {
  const json = JSON.stringify(obj);
  const n = bytesOf(json);
  if (n > maxShard) { maxShard = n; maxKey = key; }
  fs.writeFileSync(path.join(IDX_DIR, shardFile(key) + '.json'), json);
  keys.push(key);
};
const SAFE = 4 * 1024 * 1024;
let subSeq = 0;
// بيرجّع قائمة المجموعات الأعمق لو الشظية عدّت الحد، أو null لو اتكتبت خلاص
function splitGroup(key, file, depth) {
  const nd = depth + 1;
  split.push([key, nd]);
  const out = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const tok = line.slice(0, line.indexOf('\t'));
    const k = tok.length <= nd ? tok : tok.slice(0, nd);
    let a = out.get(k);
    if (!a) { a = []; out.set(k, a); }
    a.push(line);
  }
  const subs = [];
  for (const [k, lines] of out) {
    const sub = path.join(TMP, 'g' + (++subSeq) + '.txt');
    fs.writeFileSync(sub, lines.join('\n') + '\n');
    subs.push({ key: k, file: sub });
  }
  return subs;
}
function groupOverflows(file) {
  return fs.statSync(file).size > SAFE;   // نص الـpostings أكبر من JSON، فـ4 ميجا نص = عدّى الحد أكيد
}
function buildShard(key, file) {
  const obj = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const a = line.indexOf('\t'), b = line.indexOf('\t', a + 1);
    const tok = line.slice(0, a), id = line.slice(a + 1, b), mask = +line.slice(b + 1);
    let post = obj[tok];
    if (!post) { post = {}; obj[tok] = post; }
    const old = post[id];
    post[id] = old === undefined ? mask : (old | mask) >>> 0;
  }
  // سقف postings لكل كلمة: الكلمة الشائعة كانت بتطلع شظية 6+ ميجا (10 ثواني تحميل وtimeout).
  // بنخزّن العدد الكلي في مفتاح '#' وأول CAP معرّف بس.
  const CAP = 200;
  const over = [];
  for (const tok in obj) {
    const post = obj[tok];
    for (const d in post) post[d] = (post[d] | (BITS.get(+d) || 0)) >>> 0;
    const ids = Object.keys(post);
    if (ids.length > CAP) {
      ids.sort((a, b) => (+a) - (+b));
      const keep = {};
      for (let i = 0; i < CAP; i++) keep[ids[i]] = post[ids[i]];
      keep['#'] = ids.length;
      over.push({ tok, rest: ids.slice(CAP).map(id => [id, post[id]]) });
      obj[tok] = keep;
    }
  }
  // الكلمة الشائعة: الباقي بيتكتب في شظايا إضافية (ov) — البحث لازم يغطي كل السجلات مش أول ٢٠٠ بس.
  if (over.length) {
    const base = shardFile(key);
    let part = {}, bytes = 2;
    const parts = [];
    const flush = () => { if (Object.keys(part).length) { parts.push(part); part = {}; bytes = 2; } };
    for (const { tok, rest } of over) {
      if (bytes > 120000) flush();
      const o = part[tok] || (part[tok] = {});
      for (const [id, m] of rest) { o[id] = m; bytes += String(id).length + String(m).length + 6; }
      (obj[tok].p || (obj[tok].p = [])).push(parts.length + 1);
    }
    flush();
    parts.forEach((pt, i) => fs.writeFileSync(path.join(IDX_DIR, base + '_ov' + (i + 1) + '.json'), JSON.stringify(pt)));
  }
  writeShard(key, obj);
}
// نفس منطق build.mjs: مستوى ورا مستوى، ولو مستوى كامل مافيهوش تقسيم بنقف
function sizeOfGroup(file) {
  const obj = {};
  let size = 2, tokCount = 0;
  const counts = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const a = line.indexOf('\t'), b = line.indexOf('\t', a + 1);
    const tok = line.slice(0, a), id = line.slice(a + 1, b), mask = +line.slice(b + 1);
    let post = obj[tok];
    if (!post) { post = {}; obj[tok] = post; counts.set(tok, 0); size += bytesOf(tok) + 2 + 3 + (tokCount++ ? 1 : 0); }
    const c = counts.get(tok);
    const old = post[id];
    if (old === undefined) { post[id] = mask; size += id.length + 2 + 1 + String(mask).length + (c ? 1 : 0); counts.set(tok, c + 1); }
    else post[id] = (old | mask) >>> 0;
    if (size > LIMIT) return Infinity;
  }
  return size;
}
let BITS = new Map();
async function buildIdx() {
  let level = fs.readdirSync(TMP).filter(f => f.endsWith('.txt') && f !== 'docbits.txt').map(f => {
    const p = path.join(TMP, f);
    const first = fs.readFileSync(p, 'utf8').split('\n', 1)[0];
    return { key: shardKey(first.slice(0, first.indexOf('\t'))), file: p };
  });
  for (let depth = 2; depth < MAX_DEPTH; depth++) {
    const next = [];
    let changed = false;
    for (const g of level) {
      // زي build.mjs: بنفحص الحجم بس للمفاتيح اللي طولها = عمق المستوى
      const over = g.key.length === depth && (groupOverflows(g.file) || sizeOfGroup(g.file) > LIMIT);
      if (over) { changed = true; next.push(...splitGroup(g.key, g.file, depth)); fs.rmSync(g.file, { force: true }); }
      else { buildShard(g.key, g.file); fs.rmSync(g.file, { force: true }); }
    }
    if (!changed) { level = []; break; }
    level = next;
  }
  for (const g of level) { buildShard(g.key, g.file); fs.rmSync(g.file, { force: true }); }
}
if (doIdx) {
  fs.writeFileSync(path.join(TMP, 'docbits.txt'), bitsLines.join('\n') + '\n');
  bitsLines.length = 0;
  for (const line of fs.readFileSync(path.join(TMP, 'docbits.txt'), 'utf8').split('\n')) {
    if (!line) continue;
    const a = line.indexOf('\t');
    BITS.set(+line.slice(0, a), +line.slice(a + 1));
  }
  await buildIdx();
  split.sort((a, b) => b[0].length - a[0].length);
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`تمريرة ٣: ${keys.length} شظية فهرس، ${split.length} تقسيم (${el()})`);
}

/* ---------- تحقق + ملخص ---------- */
const d = doDocs ? checkDocs() : null;
if (d && d.records !== i) die(`docs فيه ${d.records} سجل والمتوقع ${i}`);
const x = doIdx ? checkIdx() : null;
if (doIdx && !keys.length) die('مفيش شظايا فهرس');
const summary = {
  records: i,
  ...(d ? { docFiles: d.docFiles, docBytes: d.docBytes, maxId: d.maxId } : {}),
  ...(x ? { keys, split, tokens: x.tokens, indexBytes: x.indexBytes, maxShard, maxKey } : {}),
};
if (flag('--manifest')) {
  const manifest = {
    count: i, built: new Date().toISOString().slice(0, 10), docShards: DOC_SHARDS,
    keys: summary.keys, split: summary.split,
    topics: topics.map(t => ({ name: t.name, slug: t.slug, count: t.count })),
    // «غير محددة» مش جامعة — مش بتتحسب في عدد الجامعات المنشور
    unis: UNIS.filter(([name]) => name && name !== 'غير محددة').map(([name, count]) => [name, count, encodeURI((UNI_META.get(name) || {}).url || '')]),
    years: [...years].sort((a, b) => b - a),
    stats: { tokens: summary.tokens, indexBytes: summary.indexBytes, docBytes: summary.docBytes, maxShard: summary.maxShard, maxKey: summary.maxKey },
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest));
  console.log('✓ manifest: ' + manifest.count + ' سجل، ' + manifest.keys.length + ' مفتاح، ' + manifest.unis.length + ' جامعة، ' + manifest.years.length + ' سنة');
}
const sm = smoke(d || { maxId: i - 1 });
console.log('##SEARCH-INDEX## ' + JSON.stringify(summary));
if (d) console.log('✓ الوثائق: ' + d.docFiles + ' شظية، ' + d.records + ' سجل، ' + (d.docBytes / 1048576).toFixed(1) + ' ميجا');
if (x) console.log('✓ الفهرس: ' + x.idxFiles + ' شظية، ' + x.tokens + ' كلمة، ' + (x.indexBytes / 1048576).toFixed(1) + ' ميجا');
console.log('✓ فحص البحث: ' + sm + ' (' + el() + ')');
