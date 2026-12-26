// المرحلة (أ) — تمريرة واحدة على الماستر تُخرج ملفًا مضغوطًا مُهيّأ للصفحات + تجميعات.
// الهدف: البناء ما يحمّلش مصفوفة الرسائل كلها في الرام. المرحلة الأولى بتقرا الماستر سجل ورا سجل
// وتكتب data/prep/recs.jsonl.gz (سجل لكل سطر، بنفس ترتيب الماستر) و data/prep/meta.json (التجميعات).
// المرحلة التانية (الصفحات) بتقرا الملف ده على دفعات.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { streamTheses } from './theses-stream.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MASTER = fs.existsSync(path.join(ROOT, 'data/master/theses.json.gz'))
  ? path.join(ROOT, 'data/master/theses.json.gz')
  : path.join(ROOT, 'data/theses.json.gz');
const OUT = path.join(ROOT, 'data/prep');
fs.mkdirSync(OUT, { recursive: true });

const AR = /[\u0600-\u06FF]/;
const DEG = { ma: 'ماجستير', phd: 'دكتوراه', doctoral: 'دكتوراه', master: 'ماجستير', ms: 'ماجستير', msc: 'ماجستير' };
const LANG = { ar: 'العربية', en: 'الإنجليزية', fr: 'الفرنسية', other: 'لغة أخرى' };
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
const uniKey = s => String(s || 'غير محددة').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\s+/g, ' ').trim();
const cleanDept = v => String(v || '').replace(/\u0640/g, '').replace(/\s+/g, ' ').trim();

// قاموس نصي: النصوص المكررة (جامعة/كلية/مصدر/تخصص/درجة/لغة/بلد) بتتكتب مرة في meta وتتأشر بالرقم.
const dict = new Map();
const dictArr = [];
const dref = s => {
  const v = String(s == null ? '' : s);
  if (!v) return -1;
  let n = dict.get(v);
  if (n === undefined) { n = dictArr.length; dict.set(v, n); dictArr.push(v); }
  return n;
};

const uniVariants = new Map();     // uniKey → Map(name → count)
const uniCount = new Map();        // canonical → count
const yearCount = new Map();
const topicCount = new Map();
const langCount = { ar: 0, en: 0, other: 0 };
const sources = new Set();
let total = 0;

const outPath = path.join(OUT, 'recs.jsonl.gz');
const gz = zlib.createGzip({ level: 6 });
const ws = fs.createWriteStream(outPath);
gz.pipe(ws);

const DROP_IDS = (() => {
  try { return new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/removed-chapter-only.json'), 'utf8'))); } catch (e) { return new Set(); }
})();

await streamTheses(MASTER, rec => {
  if (rec.id && DROP_IDS.has(rec.id)) return; // رسائل ملفها فصل مش رسالة كاملة (قاعدة المولى)
  total++;
  const id = rec.id || '';
  const title = rec.title || '';
  const titleEn = rec.title_en || (AR.test(title) ? '' : title);
  const college = cleanDept(rec.college || '');
  const uni = rec.university || 'غير محددة';
  const k = uniKey(uni);
  if (!uniVariants.has(k)) uniVariants.set(k, new Map());
  const m = uniVariants.get(k);
  m.set(uni, (m.get(uni) || 0) + 1);
  const lang = rec.language || 'ar';
  if (langCount[lang] != null) langCount[lang]++; else langCount.other++;
  if (rec.year) yearCount.set(rec.year, (yearCount.get(rec.year) || 0) + 1);
  if (rec.topic) topicCount.set(rec.topic, (topicCount.get(rec.topic) || 0) + 1);
  if (rec.source) sources.add(rec.source);

  // السجل المُهيّأ: مصفوفة مواضع ثابتة — كل الحقول اللي الصفحات محتاجاها وبس.
  const row = [
    id,
    title,
    titleEn,
    rec.author || '',
    rec.year || 0,
    dref(rec.degree || ''),
    dref(rec.language || ''),
    dref(uni),
    college,
    dref(rec.country || ''),
    dref(rec.source || ''),
    dref(rec.topic || ''),
    rec.url || '',
    rec.download || '',
    rec.format || '',
    rec.size_kb || 0,
    Array.isArray(rec.subjects) ? rec.subjects.slice(0, 6) : [],
    Array.isArray(rec.supervisors) ? rec.supervisors.slice(0, 6) : [],
    rec.abstract ? String(rec.abstract).slice(0, 600) : '',
    rec.handle || '',
    rec.linkStatus === 'dead' ? 1 : 0,
  ];
  gz.write(JSON.stringify(row) + '\n');
});

// الجامعة المعيارية: أكتر صيغة متكررة لكل مفتاح
const uniCanon = new Map();
for (const [k, m] of uniVariants) {
  const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (const name of m.keys()) uniCanon.set(name, best);
}
for (const [k, m] of uniVariants) {
  const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  let n = 0;
  for (const c of m.values()) n += c;
  uniCount.set(best, (uniCount.get(best) || 0) + n);
}
const unis = [...uniCount.entries()].sort((a, b) => b[1] - a[1]).map(([name, count], n) => {
  const slug = uniSlug(name);
  return { name, count, n, slug, first: `${n + 1}-${slug}.html`, url: `uni/${n + 1}-${slug}.html` };
});

const meta = {
  total,
  built: new Date().toISOString().slice(0, 10),
  dict: dictArr,
  unis,
  years: [...yearCount.keys()].sort((a, b) => b - a),
  yearCount: Object.fromEntries([...yearCount.entries()].sort((a, b) => b[0] - a[0])),
  topics: Object.fromEntries([...topicCount.entries()].sort((a, b) => b[1] - a[1])),
  langCount,
  sources: [...sources],
  // خريطة الصيغة→المعيار بتتكتب كأزواج [variant, canonical] عشان المرحلة التانية تطبّقها من غير إعادة حساب
  uniCanon: [...uniCanon.entries()].filter(([a, b]) => a !== b),
};
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));

gz.end();
await new Promise(r => ws.on('close', r));

const st = fs.statSync(outPath);
console.log('prep: ' + total + ' سجل · ' + (st.size / 1048576).toFixed(1) + ' ميجا مضغوط · قاموس ' + dictArr.length + ' نص · ' + unis.length + ' جامعة · ذاكرة ' + Math.round(process.resourceUsage().maxRSS / 1024) + ' ميجا');
