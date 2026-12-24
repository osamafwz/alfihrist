// يحزم سجلات الصفحة الأولى لكل جامعة في ٢٥٦ شارد (data/uni1/<n>.json.gz)
// الهدف: صفحة رقيقة (~1 ك.ب) + بيانات مضغوطة بدل ٢.٥ جيجا HTML.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pageOne } from './uni-extract.mjs';

const SHARDS = 256;
export const shardOf = base => {
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) % 1000003;
  return h % SHARDS;
};

const files = fs.readdirSync('uni').filter(f => f.endsWith('.html'));
const buckets = Array.from({ length: SHARDS }, () => []);
for (const f of files) buckets[shardOf(path.basename(f, '.html'))].push(f);

fs.mkdirSync('data/uni1', { recursive: true });
let totalRecs = 0, totalRaw = 0, totalGz = 0;
for (let i = 0; i < SHARDS; i++) {
  const target = path.join('data/uni1', i + '.json.gz');
  if (fs.existsSync(target)) continue;   // استكمال: الشارد اللي اتكتب خلاص بنعديه
  const out = {};
  for (const f of buckets[i]) {
    const base = path.basename(f, '.html');
    const html = fs.readFileSync(path.join('uni', f), 'utf8');
    const recs = pageOne(html);
    out[base] = recs;
    totalRecs += recs.length;
  }
  const raw = Buffer.from(JSON.stringify(out), 'utf8');
  const gz = zlib.gzipSync(raw, { level: 6 });
  fs.writeFileSync(path.join('data/uni1', i + '.json.gz'), gz);
  totalRaw += raw.length; totalGz += gz.length;
}
console.log(JSON.stringify({
  pages: files.length, records: totalRecs,
  raw_mb: +(totalRaw / 1048576).toFixed(1), gz_mb: +(totalGz / 1048576).toFixed(1),
  shards: SHARDS
}, null, 1));
