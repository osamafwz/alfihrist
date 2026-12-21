#!/usr/bin/env node
/**
 * Remove thesis records whose record url (or pdf url) appears in a harvester failure list.
 *
 *   node build/theses/remove.mjs --list /downloads/neelain_unverified_b1.json
 *
 * Two streaming passes over data/theses.json.gz (never loads it whole):
 * pass 1 collects what matches, pass 2 writes the survivors with a fresh meta count.
 * Removed records are appended to data/removed-no-pdf.json with the reason.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DATA = path.join(ROOT, 'data', 'theses.json.gz');
const REMOVED = path.join(ROOT, 'data', 'removed-no-pdf.json');
const argv = process.argv.slice(2);
const arg = (n, d = '') => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const listPath = arg('list');
if (!listPath) { console.error('missing --list'); process.exit(2); }

const norm = s => String(s || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
const list = JSON.parse(fs.readFileSync(listPath, 'utf8'));
const rows = Array.isArray(list) ? list : (list.records || []);
const dead = new Set();
for (const r of rows) {
  const u = norm(r.record_url || r.url);
  if (u) dead.add(u);
  const p = norm(r.pdf || r.download);
  if (p) dead.add(p);
}
console.log(`list ${rows.length} records, ${dead.size} keys`);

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

// pass 1
const removed = [];
let total = 0;
for await (const txt of iterRecords()) {
  total++;
  const r = JSON.parse(txt);
  if (dead.has(norm(r.url)) || dead.has(norm(r.download))) removed.push(r);
}
if (!removed.length) { console.log(`nothing to remove (index ${total})`); process.exit(0); }

// pass 2
const tmp = DATA + '.tmp';
const gz = zlib.createGzip({ level: 9 });
const out = fs.createWriteStream(tmp);
gz.pipe(out);
const w = str => new Promise(res => { if (gz.write(str)) res(); else gz.once('drain', res); });
const kept = total - removed.length;
await w('{"meta":' + JSON.stringify({ generated: new Date().toISOString().slice(0, 10), count: kept }) + ',"records":[');
let first = true, seen = 0;
for await (const txt of iterRecords()) {
  seen++;
  const r = JSON.parse(txt);
  if (dead.has(norm(r.url)) || dead.has(norm(r.download))) continue;
  await w((first ? '' : ',') + txt);
  first = false;
}
await w(']}');
await new Promise(res => gz.end(res));
await new Promise(res => out.on('close', res));
fs.renameSync(tmp, DATA);
console.log(`removed ${removed.length} | before ${total} | after ${kept} | scanned ${seen}`);

let rem = { meta: {}, records: [] };
try { rem = JSON.parse(fs.readFileSync(REMOVED, 'utf8')); } catch {}
rem.records = (rem.records || []).concat(removed.map(r => ({ ...r, removedReason: 'pdf link returns JSON/HTML, not %PDF (harvester confirmed)' })));
rem.meta = { ...(rem.meta || {}), count: rem.records.length };
fs.writeFileSync(REMOVED, JSON.stringify(rem));
console.log(`removed-no-pdf now ${rem.records.length}`);
