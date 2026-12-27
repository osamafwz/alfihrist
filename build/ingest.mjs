#!/usr/bin/env node
/**
 * Incremental ingest + publish pipeline.
 *
 *   node build/ingest.mjs --batch /downloads/batch.json --source tlemcen \
 *        --university "جامعة تلمسان" --country "الجزائر" [--push] [--no-verify]
 *
 * What it does:
 *   1. reads a harvester batch (array of records: title, title_en, author, advisor,
 *      publisher, dept, year, degree, language, subjects, record_url, pdf)
 *   2. normalises degree / language, classifies into one of the 15 topics
 *   3. drops duplicates against the existing index (key: record_url, then pdf url)
 *   4. verifies every remaining record's pdf with a real request (application/pdf)
 *   5. appends the verified ones to data/theses.json.gz, updates data/ingest-state.json
 *   6. rebuilds the site, and with --push commits + pushes to GitHub Pages
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data', 'master', 'theses.json.gz');
const STATE = path.join(ROOT, 'data', 'ingest-state.json');
const REMOVED = path.join(ROOT, 'data', 'removed-no-pdf.json');
const REPO = 'https://github.com/osamafwz/alfihrist.git';

const argv = process.argv.slice(2);
const arg = (name, def = '') => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const flag = name => argv.includes('--' + name);

const batchPath = arg('batch');
if (!batchPath) { console.error('missing --batch <file.json>'); process.exit(2); }
const source = arg('source', 'ingest');
const university = arg('university', '');
const country = arg('country', '');
const doPush = flag('push');
const doVerify = !flag('no-verify');
const doBuild = !flag('no-build');
const CONCURRENCY = parseInt(arg('concurrency', '6'), 10) || 6;

const DEGREE = {
  doctorat: 'phd', docteur: 'phd', doctorate: 'phd', phd: 'phd', dissertation: 'phd', دكتوراه: 'phd', 'دكتوراة': 'phd', thesis: 'phd', thèse: 'phd',
  magister: 'ma', master: 'ma', mastere: 'ma', mastère: 'ma', ماجستير: 'ma', magistère: 'ma',
  licence: 'diploma', license: 'diploma', diplome: 'diploma', diplôme: 'diploma', 'دبلوم': 'diploma', 'دبلوم عالي': 'diploma',
};
const LANG = { ar: 'ar', arabe: 'ar', arabic: 'ar', عربي: 'ar', العربية: 'ar', 'الإنجليزية': 'en', 'الانجليزية': 'en', 'إنجليزيه': 'en', en: 'en', eng: 'en', english: 'en', anglais: 'en', إنجليزي: 'en', fr: 'fr', fre: 'fr', fra: 'fr', french: 'fr', français: 'fr', francais: 'fr', فرنساوي: 'fr' };

const KEYWORDS = {
  medicine: ['طب', 'طبي', 'صيدل', 'تمريض', 'بيطر', 'صحة', 'medecin', 'médecin', 'medicin', 'pharm', 'dent', 'santé', 'sante', 'health', 'nursing', 'veterin', 'clinic', 'biolog médical'],
  education: ['تربو', 'تعليم', 'مناهج', 'مدرس', 'معلم', 'educat', 'éducat', 'pedagog', 'pédagog', 'didact', 'enseign', 'curricul', 'school', 'مدرسة'],
  business: ['اقتصاد', 'إدارة', 'محاسب', 'مالية', 'تسويق', 'مصرف', 'بنك', 'تجارة', 'econ', 'gestion', 'management', 'commerc', 'comptab', 'financ', 'market', 'bank', 'audit', 'entrepr', 'business'],
  law: ['قانون', 'حقوق', 'تشريع', 'droit', 'law', 'jurid', 'législ', 'legisl', 'constitution'],
  engineering: ['هندسة', 'ميكانيك', 'كهرب', 'مدني', 'معمار', 'عمارة', 'genie', 'génie', 'engineer', 'ingénieur', 'ingenieur', 'mecaniq', 'mécanique', 'electr', 'électr', 'civil', 'architect', 'urbanis', 'hydraul', 'industriel'],
  social: ['اجتماع', 'تاريخ', 'جغراف', 'إعلام', 'صحاف', 'سياس', 'علاقات دولية', 'انثروبولوج', 'أنثروبولوج', 'sociolog', 'histoir', 'history', 'geograph', 'géograph', 'media', 'média', 'journal', 'politi', 'anthropolog', 'relations internationales', 'civilis'],
  literature: ['أدب', 'لغة', 'لغو', 'شعر', 'نقد', 'ترجم', 'litterat', 'littérat', 'literature', 'langue', 'linguist', 'poes', 'poés', 'traduct', 'critiq', 'semiot', 'discours'],
  psychology: ['نفس', 'إرشاد', 'psycholog', 'psychol', 'orthophon', 'cognitive', 'معرفي'],
  sharia: ['شريع', 'فقه', 'إسلام', 'قرآن', 'حديث', 'أصول الدين', 'علوم إسلامية', 'islam', 'charia', 'fiqh', 'coran', 'sunnah'],
  science: ['فيزياء', 'كيمياء', 'أحياء', 'رياضيات', 'جيولوج', 'علوم', 'physiq', 'chimie', 'biolog', 'math', 'geolog', 'géolog', 'science', 'physic', 'chemistry', 'statist', 'astronom'],
  computing: ['حاسوب', 'برمج', 'شبكات', 'بيانات', 'ذكاء اصطناعي', 'معلوماتية', 'informat', 'comput', 'logiciel', 'software', 'reseau', 'réseau', 'network', 'intelligence artificielle', 'data', 'telecom', 'télécom'],
  arts: ['فنون', 'فن ', 'تصميم', 'موسيق', 'مسرح', 'سينما', 'arts', 'art ', 'design', 'musiq', 'théâtre', 'theatre', 'cinema', 'peinture', 'plastiq'],
  agriculture: ['زراع', 'نبات', 'غذاء', 'agronom', 'agricol', 'agriculture', 'aliment', 'vegetal', 'végétal', 'forest', 'zootechn'],
  sport: ['رياضة', 'رياضي', 'بدنية', 'sport', 'education physique', 'staps', 'entrainement', 'entraînement'],
};

function classify(rec) {
  const dept = String(rec.dept || rec.department || rec.college || '').toLowerCase();
  const title = String(rec.title || '').toLowerCase();
  const subs = Array.isArray(rec.subjects) ? rec.subjects.join(' ').toLowerCase() : String(rec.subject || '').toLowerCase();
  let best = 'other', bestScore = 0;
  for (const [slug, words] of Object.entries(KEYWORDS)) {
    let s = 0;
    for (const w of words) {
      if (dept.includes(w)) s += 3;
      if (title.includes(w)) s += 1;
      if (subs.includes(w)) s += 1;
    }
    if (s > bestScore) { bestScore = s; best = slug; }
  }
  return bestScore > 0 ? best : 'other';
}

const absHash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003; return h % 256; };

function cleanAbstract(v) {
  let s = String(v || '');
  for (let i = 0; i < 2; i++) s = s.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, (m) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    if (m[1] === '#') { const code = m[2] === 'x' || m[2] === 'X' ? parseInt(m.slice(3, -1), 16) : parseInt(m.slice(2, -1), 10); return Number.isFinite(code) ? String.fromCodePoint(code) : m; }
    const k = m.slice(1, -1).toLowerCase();
    return Object.prototype.hasOwnProperty.call(named, k) ? named[k] : m;
  });
  s = s.replace(/<\/?[a-zA-Z][a-zA-Z0-9]*(\s[^<>]{0,60})?\/?>/g, ' ');
  return s.replace(/\u00a0/g, ' ').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

const norm = s => String(s || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');

async function verifyPdf(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'AlFihrist/1.0', Range: 'bytes=0-1023' }, signal: ctrl.signal, redirect: 'follow' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // read only the first chunk so big PDFs (7-17 MB) are never downloaded
      let head = new Uint8Array(0);
      if (res.body) {
        const reader = res.body.getReader();
        const first = await reader.read();
        if (first && first.value) head = first.value.subarray(0, 1024);
        try { await reader.cancel(); } catch {}
      }
      clearTimeout(t);
      const magic = head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
      if ((res.ok || res.status === 206) && (ct.includes('pdf') || magic)) return true;
      if (res.status === 429 || res.status >= 500) { await new Promise(r => setTimeout(r, 2500)); continue; }
      return false;
    } catch {
      clearTimeout(t);
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  return false;
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}


async function* iterRecords() {
  const stream = fs.createReadStream(DATA).pipe(zlib.createGunzip());
  const dec = new TextDecoder('utf-8');
  let buf = '', started = false;
  for await (const chunk of stream) {
    buf += dec.decode(chunk, { stream: true });
    if (!started) {
      const i = buf.indexOf('"records"');
      if (i < 0) continue;
      const j = buf.indexOf('[', i);
      if (j < 0) continue;
      buf = buf.slice(j + 1); started = true;
    }
    let k = 0, depth = 0, inStr = false, esc = false, start = -1;
    const done = [], n = buf.length;
    while (k < n) {
      const c = buf[k];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') { if (depth === 0) start = k; depth++; }
      else if (c === '}') { depth--; if (depth === 0 && start >= 0) { done.push(buf.slice(start, k + 1)); start = -1; } }
      else if (c === ']' && depth === 0) { for (const o of done) yield o; return; }
      k++;
    }
    for (const o of done) yield o;
    buf = start >= 0 ? buf.slice(start) : '';
  }
}
const baseCount = await (async () => { let n = 0; for await (const _ of iterRecords()) n++; return n; })();

const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
const rows = Array.isArray(batch) ? batch : (batch.records || []);
console.log(`batch ${path.basename(batchPath)}: ${rows.length} records`);

const seenUrl = new Set(); const seenPdf = new Set(); const seenId = new Set();
for await (const t of iterRecords()) { const r = JSON.parse(t); seenUrl.add(norm(r.url)); seenPdf.add(norm(r.download)); seenId.add(r.id); }
// records removed as duplicates must never come back through a later batch
try {
  const dups = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'removed-duplicates.json'), 'utf8'));
  for (const r of dups.records || []) if (r.url) seenUrl.add(norm(r.url));
} catch {}

const prepared = [];
let dup = 0, invalid = 0;
for (const b of rows) {
  const recordUrl = String(b.record_url || b.url || '').trim();
  const pdf = String(b.pdf || b.download || b.pdf_url || '').trim();
  const title = String(b.title || '').trim();
  if (!title || !/^https?:\/\//.test(pdf)) { invalid++; continue; }
  if (recordUrl && seenUrl.has(norm(recordUrl))) { dup++; continue; }
  if (seenPdf.has(norm(pdf))) { dup++; continue; }
  const idBase = (recordUrl || pdf).replace(/^https?:\/\/(www\.)?/, '').replace(/[^A-Za-z0-9]+/g, '-').slice(-40).replace(/^-|-$/g, '');
  let id = `${source}-${idBase}`;
  let n = 1;
  while (seenId.has(id)) id = `${source}-${idBase}-${++n}`;
  seenId.add(id);
  const yearNum = parseInt(String(b.year || '').replace(/\D/g, '').slice(0, 4), 10);
  prepared.push({
    id,
    title,
    title_en: String(b.title_en || '').trim(),
    author: String(b.author || '').trim(),
    supervisors: Array.isArray(b.advisor) ? b.advisor.filter(Boolean) : (b.advisor ? [String(b.advisor)] : (b.supervisor ? [String(b.supervisor)] : [])),
    abstract: cleanAbstract(b.abstract || b.summary || ''),
    year: Number.isFinite(yearNum) && yearNum > 1900 && yearNum < 2100 ? yearNum : null,
    degree: DEGREE[String(b.degree || '').trim().toLowerCase()] || '',
    language: LANG[String(b.language || '').trim().toLowerCase()] || '',
    university: university || String(b.publisher || '').trim() || 'غير محددة',
    country: country || '',
    college: String(b.dept || b.department || b.college || '').trim(),
    subjects: Array.isArray(b.subjects) ? b.subjects.filter(Boolean).slice(0, 6) : (b.subject ? [String(b.subject).trim()] : []),
    url: recordUrl,
    download: pdf,
    format: 'PDF',
    size_kb: b.size_mb ? Math.round(Number(b.size_mb) * 1024) : null,
    source,
    topic: classify(b),
  });
}
console.log(`prepared ${prepared.length} | duplicates ${dup} | invalid ${invalid}`);

let verified = prepared;
let rejectedPdf = [];
if (doVerify && prepared.length) {
  const results = await pool(prepared, CONCURRENCY, async r => ({ r, ok: await verifyPdf(r.download) }));
  verified = results.filter(x => x.ok).map(x => x.r);
  rejectedPdf = results.filter(x => !x.ok).map(x => x.r);
  console.log(`pdf verified ${verified.length} | rejected ${rejectedPdf.length}`);
}

const tmpData = DATA + '.tmp';
{
  const gz = zlib.createGzip({ level: 9 });
  const out = fs.createWriteStream(tmpData);
  gz.pipe(out);
  const w = (str) => new Promise(res => { if (gz.write(str)) res(); else gz.once('drain', res); });
  await w('{"meta":' + JSON.stringify({ generated: new Date().toISOString().slice(0, 10), count: baseCount + verified.length }) + ',"records":[');
  let first = true;
  for await (const t of iterRecords()) { await w((first ? '' : ',') + t); first = false; }
  for (const r of verified) { await w((first ? '' : ',') + JSON.stringify(r)); first = false; }
  await w(']}');
  await new Promise(res => gz.end(res));
  await new Promise(res => out.on('close', res));
}
fs.renameSync(tmpData, DATA);
const totalAfter = baseCount + verified.length;

// abstracts live only in data/abs/<n>.json (lazy-loaded by the thesis page, never in search)
const ABS_DIR = path.join(ROOT, 'data', 'abs');
fs.mkdirSync(ABS_DIR, { recursive: true });
const absShards = {};
let absCount = 0;
for (const r of verified) {
  if (!r.abstract) continue;
  const n = absHash(r.id);
  const f = path.join(ABS_DIR, n + '.json');
  if (!absShards[n]) { try { absShards[n] = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { absShards[n] = {}; } }
  absShards[n][r.id] = r.abstract;
  absCount++;
}
// مسار الملخصات ملغي بقرار المولى (2026-12-16)
console.log(`abstracts skipped ${absCount} (path cancelled by owner decision)`);

if (rejectedPdf.length) {
  let rem = { meta: {}, records: [] };
  try { rem = JSON.parse(fs.readFileSync(REMOVED, 'utf8')); } catch {}
  rem.records = (rem.records || []).concat(rejectedPdf.map(r => ({ ...r, removedReason: 'pdf did not return application/pdf at ingest' })));
  rem.meta = { ...(rem.meta || {}), count: rem.records.length };
  fs.writeFileSync(REMOVED, JSON.stringify(rem));
}

let state = { batches: [] };
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
const entry = {
  at: new Date().toISOString(), file: path.basename(batchPath), source, university, country,
  received: rows.length, prepared: prepared.length, added: verified.length,
  duplicates: dup, invalid, rejectedNotPdf: rejectedPdf.length, totalAfter,
};
state.lastSource = source;
state.lastBatch = entry;
state.updated = entry.at;
state.totalRecords = totalAfter;
state.batches = (state.batches || []).concat(entry);
fs.writeFileSync(STATE, JSON.stringify(state, null, 1));

console.log('building…');
if (doBuild) execFileSync(process.execPath, [path.join(ROOT, 'build', 'build.mjs')], { cwd: ROOT, stdio: 'inherit' });

if (doPush) {
  const tokenFile = process.env.GITHUB_TOKEN_FILE || '/home/sandbox/.vault/github-token-mazazeek-deploy-953122/password';
  const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
  if (!token) { console.error('no github token at ' + tokenFile + ' — build done, not pushed'); }
  else {
    const msg = `ingest ${source}: +${verified.length} (${totalAfter} total)`;
    execFileSync('git', ['add', '-A'], { cwd: ROOT });
    execFileSync('git', ['-c', 'user.name=Al-Fihrist Bot', '-c', 'user.email=osamafwz@gmail.com', 'commit', '-q', '-m', msg], { cwd: ROOT });
    execFileSync('git', ['push', `https://x-access-token:${token}@github.com/osamafwz/alfihrist.git`, 'main'], { cwd: ROOT, stdio: 'inherit' });
    console.log('pushed: ' + msg);
  }
}

const sample = verified.slice(0, 20).map(r => `thesis.html?id=${encodeURIComponent(r.id)}`);
fs.writeFileSync('/tmp/ingest-last.json', JSON.stringify({ entry, liveSample: sample }, null, 1));
console.log(JSON.stringify(entry, null, 1));
