#!/usr/bin/env node
/**
 * Apply harvester corrections to the thesis store, keyed by record url.
 *
 *   node build/theses/patch.mjs --dept /downloads/dept_college_patch.json \
 *        --fixes /downloads/asu_fixes.json /downloads/auc_fixes.json
 *
 * dept  : [{record_url, college, department}]  → college field
 * fixes : {delete:[urls], patch:[{record_url, ...fields}]}  → delete / update year, abstract
 * Streams the archive twice (collect, then rewrite) and refreshes the lazy
 * abstract shards for every abstract it changes.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DATA = path.join(ROOT, 'data', 'theses.json.gz');
const ABS = path.join(ROOT, 'data', 'abs');
const argv = process.argv.slice(2);
const vals = n => { const out = []; for (let i = 0; i < argv.length; i++) if (argv[i] === '--' + n) { let j = i + 1; while (j < argv.length && !argv[j].startsWith('--')) out.push(argv[j++]); } return out; };

const norm = s => String(s || '').trim().replace(/\/+$/, '');
const dept = new Map();
for (const p of vals('dept')) {
  const rows = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const r of (Array.isArray(rows) ? rows : rows.records || [])) {
    const k = norm(r.record_url || r.url);
    if (k) dept.set(k, r);
  }
}
const del = new Set();
const patch = new Map();
for (const p of vals('fixes')) {
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const u of d.delete || []) del.add(norm(u));
  for (const r of d.patch || []) {
    const k = norm(r.record_url || r.url);
    if (!k) continue;
    const o = patch.get(k) || {};
    for (const [f, v] of Object.entries(r)) if (f !== 'record_url' && f !== 'url') o[f] = v;
    patch.set(k, o);
  }
}
console.log(`dept ${dept.size} | delete ${del.size} | patch ${patch.size}`);

const absHash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003; return h % 256; };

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

// pass 1: count and collect abstract updates
let total = 0, willRemove = 0, hitDept = 0, hitPatch = 0;
const absUpdates = new Map();
for await (const txt of iterRecords()) {
  total++;
  const r = JSON.parse(txt);
  const u = norm(r.url);
  if (del.has(u)) { willRemove++; continue; }
  if (dept.has(u)) hitDept++;
  const p = patch.get(u);
  if (p) {
    hitPatch++;
    if (Object.prototype.hasOwnProperty.call(p, 'abstract')) absUpdates.set(r.id, String(p.abstract || ''));
  }
}
console.log(`total ${total} | remove ${willRemove} | dept hits ${hitDept} | patch hits ${hitPatch} | abstract updates ${absUpdates.size}`);

// pass 2: rewrite
const tmp = DATA + '.tmp';
const gz = zlib.createGzip({ level: 9 });
const out = fs.createWriteStream(tmp);
gz.pipe(out);
const w = str => new Promise(res => { if (gz.write(str)) res(); else gz.once('drain', res); });
const kept = total - willRemove;
await w('{"meta":' + JSON.stringify({ generated: new Date().toISOString().slice(0, 10), count: kept }) + ',"records":[');
let first = true, changedDept = 0, changedPatch = 0;
for await (const txt of iterRecords()) {
  const r = JSON.parse(txt);
  const u = norm(r.url);
  if (del.has(u)) continue;
  const d = dept.get(u);
  if (d) {
    const v = String(d.department || d.college || '').trim();
    if (v && r.college !== v) { r.college = v; changedDept++; }
  }
  const p = patch.get(u);
  if (p) {
    let touched = false;
    if (Object.prototype.hasOwnProperty.call(p, 'year')) {
      const y = String(p.year || '').replace(/\D/g, '').slice(0, 4);
      const val = y && Number(y) > 1900 && Number(y) < 2100 ? Number(y) : null;
      if (r.year !== val) { r.year = val; touched = true; }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'abstract')) {
      const val = String(p.abstract || '');
      if (r.abstract !== val) { r.abstract = val; touched = true; }
    }
    if (touched) changedPatch++;
  }
  await w((first ? '' : ',') + JSON.stringify(r));
  first = false;
}
await w(']}');
await new Promise(res => gz.end(res));
await new Promise(res => out.on('close', res));
fs.renameSync(tmp, DATA);
console.log(`rewritten kept ${kept} | college changed ${changedDept} | patch changed ${changedPatch}`);

// abstract shards
const shards = {};
for (const [id, ab] of absUpdates) {
  const n = absHash(id);
  const f = path.join(ABS, n + '.json');
  if (!shards[n]) { try { shards[n] = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { shards[n] = {}; } }
  if (ab) shards[n][id] = ab; else delete shards[n][id];
}
for (const [n, obj] of Object.entries(shards)) fs.writeFileSync(path.join(ABS, n + '.json'), JSON.stringify(obj));
console.log(`abstract shards updated ${Object.keys(shards).length}`);
