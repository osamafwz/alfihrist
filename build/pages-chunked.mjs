// بناء الصفحات على دفعات: ما بيحمّلش مصفوفة الرسائل كلها في الرام.
// المرحلة (١) هنا: تمريرة تجميعات + فهرس مضغوط (جامعة/تخصص/سنة/لغة لكل سجل).
// المرحلة (٢) (الرسم) بتقرا الفهرس + prep على دفعات وبتكتب الصفحات بالتتابع.
//
// Usage: node build/pages-chunked.mjs --agg
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREP = path.join(ROOT, 'data/prep/recs.jsonl.gz');
const META = path.join(ROOT, 'data/prep/meta.json');
const OUT_IDX = path.join(ROOT, 'data/prep/index.json.gz');
const OUT_AGG = path.join(ROOT, 'data/prep/agg.json');

const mem = tag => console.log('MEM ' + tag + ' rss=' + Math.round(process.memoryUsage().rss / 1048576) + 'MB maxRSS=' + Math.round(process.resourceUsage().maxRSS / 1024) + 'MB');

const meta = JSON.parse(fs.readFileSync(META, 'utf8'));
const uniIdx = new Map(meta.unis.map((u, n) => [u.name, n]));

const uniCount = new Map();
const topicCount = new Map();
const yearCount = new Map();
const langCount = { ar: 0, en: 0, other: 0 };

// الفهرس: سطر لكل سجل [id, uniIdx, topicIdx, year, langIdx]
const gz = zlib.createGzip({ level: 6 });
const ws = fs.createWriteStream(OUT_IDX);
gz.pipe(ws);

let n = 0;
const topicIdx = new Map();
const tIdx = t => { let x = topicIdx.get(t); if (x === undefined) { x = topicIdx.size; topicIdx.set(t, x); } return x; };
const langIdx = l => (l === 'ar' || !l) ? 0 : (l === 'en' ? 1 : 2);

const rl = readline.createInterface({ input: fs.createReadStream(PREP).pipe(zlib.createGunzip()), crlfDelay: Infinity });
for await (const line of rl) {
  if (!line) continue;
  const a = JSON.parse(line);
  const uni = a[7] >= 0 ? meta.dict[a[7]] : 'غير محددة';
  const topic = a[11] >= 0 ? meta.dict[a[11]] : '';
  const year = a[4] || 0;
  const lang = a[6] >= 0 ? meta.dict[a[6]] : '';
  const ui = uniIdx.has(uni) ? uniIdx.get(uni) : -1;
  uniCount.set(ui, (uniCount.get(ui) || 0) + 1);
  topicCount.set(topic, (topicCount.get(topic) || 0) + 1);
  if (year) yearCount.set(year, (yearCount.get(year) || 0) + 1);
  const li = langIdx(lang);
  if (li === 0) langCount.ar++; else if (li === 1) langCount.en++; else langCount.other++;
  gz.write(JSON.stringify([a[0], ui, tIdx(topic), year, li]) + '\n');
  n++;
  if (n % 50000 === 0) mem('pass1:' + n);
}
gz.end();
await new Promise(r => ws.on('close', r));

const agg = {
  total: n,
  built: new Date().toISOString().slice(0, 10),
  unis: meta.unis.map((u, i) => ({ ...u, count: uniCount.get(i) || 0 })).filter(u => u.count > 0),
  topics: [...topicCount.entries()].map(([name, count], i) => ({ name, count, idx: i })).sort((a, b) => b.count - a.count),
  topicIdx: [...topicIdx.keys()],
  years: [...yearCount.entries()].sort((a, b) => b[0] - a[0]),
  langCount,
};
fs.writeFileSync(OUT_AGG, JSON.stringify(agg));
mem('end');
console.log('agg: ' + n + ' سجل · ' + agg.unis.length + ' جامعة · ' + agg.topics.length + ' تخصص · index=' + (fs.statSync(OUT_IDX).size / 1048576).toFixed(1) + ' ميجا');
