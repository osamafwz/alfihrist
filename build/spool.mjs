// مرحلة تجهيز البناء على دفعات: تقسيم سجلات الرسائل على دلوات (buckets) على القرص،
// بحيث تقدر المرحلة اللي بعدها ترسم صفحات الجامعات دلو ورا دلو من غير ما تحمّل المصفوفة كلها.
//
// Usage: node build/spool.mjs [--buckets 128]
// يكتب: /tmp/pchunk/b-000.jsonl … (سطر JSON لكل سجل)
//        /tmp/pchunk/variants.json  (توحيد أسماء الجامعات: uniKey -> {الاسم: العدد})
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREP = path.join(ROOT, 'data/prep/recs.jsonl.gz');
const META = path.join(ROOT, 'data/prep/meta.json');
const OUT = process.env.SPOOL_DIR || '/tmp/pchunk';

const argv = process.argv.slice(2);
const bi = argv.indexOf('--buckets');
const NB = bi >= 0 ? Number(argv[bi + 1]) : 128;

const mem = tag => console.log('MEM ' + tag + ' rss=' + Math.round(process.memoryUsage().rss / 1048576) + 'MB maxRSS=' + Math.round(process.resourceUsage().maxRSS / 1024) + 'MB');

const meta = JSON.parse(fs.readFileSync(META, 'utf8'));
const dict = meta.dict || [];
const uniKey = s => String(s || 'غير محددة')
  .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/\s+/g, ' ').trim();

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const streams = [];
for (let i = 0; i < NB; i++) streams.push(fs.createWriteStream(path.join(OUT, 'b-' + String(i).padStart(3, '0') + '.jsonl')));

const bucketOf = k => parseInt(crypto.createHash('md5').update(k).digest('hex').slice(0, 8), 16) % NB;

const variants = new Map();
let n = 0;
const rl = readline.createInterface({
  input: fs.createReadStream(PREP).pipe(zlib.createGunzip()),
  crlfDelay: Infinity,
});
for await (const line of rl) {
  if (!line) continue;
  const a = JSON.parse(line);
  const uni = a[7] >= 0 ? dict[a[7]] : '';
  const k = uniKey(uni);
  let m = variants.get(k);
  if (!m) { m = new Map(); variants.set(k, m); }
  m.set(uni || 'غير محددة', (m.get(uni || 'غير محددة') || 0) + 1);
  const row = [
    a[0],                       // id
    a[1],                       // title
    a[3],                       // author
    uni,                        // university (raw)
    a[4] || 0,                  // year
    a[5] >= 0 ? dict[a[5]] : '',// degree
    a[6] >= 0 ? dict[a[6]] : '',// language
    a[11] >= 0 ? dict[a[11]] : '', // topic
    a[18] || '',                // abstract
    a[10] >= 0 ? dict[a[10]] : '', // source
    a[19] || '',                // handle
    a[12] || '',                // url
    a[13] || '',                // download
  ];
  streams[bucketOf(k)].write(JSON.stringify(row) + '\n');
  n++;
  if (n % 100000 === 0) mem('spool:' + n);
}
await Promise.all(streams.map(s => new Promise(r => s.end(r))));

const vOut = {};
for (const [k, m] of variants) {
  let best = '', bc = -1;
  for (const [name, c] of m) if (c > bc) { best = name; bc = c; }
  vOut[k] = best;
}
fs.writeFileSync(path.join(OUT, 'variants.json'), JSON.stringify(vOut));
mem('end');
const sizes = fs.readdirSync(OUT).filter(f => f.endsWith('.jsonl')).map(f => fs.statSync(path.join(OUT, f)).size);
console.log('spool: ' + n + ' سجل · ' + NB + ' دلو · ' + (sizes.reduce((x, y) => x + y, 0) / 1048576).toFixed(1) + ' ميجا · أكبر دلو ' + (Math.max(...sizes) / 1048576).toFixed(1) + ' ميجا · ' + variants.size + ' مفتاح جامعة');
