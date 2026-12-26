// إضافة سجلات رسائل جديدة للماستر بدون تحميل الملف كله في الرام.
// الاستخدام: node build/theses-append.mjs --batch /tmp/theses_new.json
// الماستر ملف JSON واحد {meta, records[]} — فبنقراه streaming ونكتب نسخة جديدة بنفس الشكل.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { streamTheses } from './theses-stream.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MASTER = path.join(ROOT, 'data/master/theses.json.gz');
const args = process.argv.slice(2);
const batches = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--batch') batches.push(args[i + 1]);

const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const ids = new Set();
const urls = new Set();
const titles = new Set();

const TMPL = MASTER + '.records.jsonl';
const out = fs.openSync(TMPL, 'w');
let n = 0;
await streamTheses(MASTER, rec => {
  ids.add(rec.id);
  if (rec.url) urls.add(norm(rec.url));
  if (rec.download) urls.add(norm(rec.download));
  titles.add(norm(rec.title));
  fs.writeSync(out, JSON.stringify(rec) + '\n');
  n++;
});
fs.closeSync(out);
console.log('master records: ' + n);

const added = [];
let dup = 0;
for (const f of batches) {
  const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const r of rows) {
    if (!r.id || !r.title) continue;
    if (ids.has(r.id) || (r.url && urls.has(norm(r.url))) || (r.download && urls.has(norm(r.download))) || titles.has(norm(r.title))) { dup++; continue; }
    ids.add(r.id);
    if (r.url) urls.add(norm(r.url));
    if (r.download) urls.add(norm(r.download));
    titles.add(norm(r.title));
    added.push(r);
  }
}
console.log('new: ' + added.length + ' · dup: ' + dup);

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(MASTER, MASTER + '.bak-' + stamp);
const TMPGZ = MASTER + '.tmp';
const zlib = await import('node:zlib');
const gz = zlib.createGzip({ level: 9 });
const ws = fs.createWriteStream(TMPGZ);
gz.pipe(ws);
const write = s => new Promise(r => { if (!gz.write(s)) gz.once('drain', r); else r(); });
const total = n + added.length;
await write('{"meta":{"generated":"' + new Date().toISOString().slice(0, 10) + '","count":' + total + '},"records":[');
let first = true;
const rl = fs.createReadStream(TMPL, { highWaterMark: 1 << 20 });
const readline = await import('node:readline');
for await (const line of readline.createInterface({ input: rl, crlfDelay: Infinity })) {
  if (!line) continue;
  await write((first ? '' : ',') + line);
  first = false;
}
for (const r of added) { await write(',' + JSON.stringify(r)); }
await write(']}');
gz.end();
await new Promise(r => ws.on('close', r));
fs.renameSync(TMPGZ, MASTER);
fs.unlinkSync(TMPL);
console.log('master written: ' + total + ' records · backup ' + path.basename(MASTER + '.bak-' + stamp));
