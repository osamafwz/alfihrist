// يحزم سجلات الصفحة الأولى لكل جامعة في ٢٥٦ شارد (data/uni1/<n>.json + .json.gz)
// المصدر: data/uni/<base>-1.json (يكتبها البناء) — مش صفحات HTML قديمة.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SHARDS = 256;
export const shardOf = base => {
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) % 1000003;
  return h % SHARDS;
};

const dir = 'data/uni';
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /-1\.json$/.test(f)) : [];
const buckets = Array.from({ length: SHARDS }, () => []);
for (const f of files) {
  const base = path.basename(f, '-1.json');
  buckets[shardOf(base)].push([base, f]);
}

fs.mkdirSync('data/uni1', { recursive: true });
let totalRecs = 0, totalRaw = 0, totalGz = 0, unis = 0;
for (let i = 0; i < SHARDS; i++) {
  const out = {};
  for (const [base, f] of buckets[i]) {
    try {
      const recs = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (Array.isArray(recs) && recs.length) { out[base] = recs; totalRecs += recs.length; unis++; }
    } catch {}
  }
  const raw = Buffer.from(JSON.stringify(out), 'utf8');
  const gz = zlib.gzipSync(raw, { level: 6 });
  fs.writeFileSync(path.join('data/uni1', i + '.json'), raw);
  fs.writeFileSync(path.join('data/uni1', i + '.json.gz'), gz);
  totalRaw += raw.length; totalGz += gz.length;
}
console.log(JSON.stringify({ universities: unis, files: files.length, records: totalRecs,
  raw_mb: +(totalRaw / 1048576).toFixed(1), gz_mb: +(totalGz / 1048576).toFixed(1), shards: SHARDS }, null, 1));
