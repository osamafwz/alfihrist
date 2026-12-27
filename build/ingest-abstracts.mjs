#!/usr/bin/env node
/**
 * Abstracts-only merge. Updates the lazy abstract shards for records that are
 * already on the site. Touches nothing else: not data/theses.json, not the
 * search index, not the record shards, not the site build.
 *
 *   node build/ingest-abstracts.mjs --batch /downloads/abs.json [--dry] [--push]
 *
 * Batch shape: [{"record_url": "...", "abstract": "..."}, ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data', 'theses.json');
const ABS_DIR = path.join(ROOT, 'data', 'abs');

const argv = process.argv.slice(2);
const arg = (name, def = '') => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const flag = name => argv.includes('--' + name);

const batchPath = arg('batch');
if (!batchPath) { console.error('missing --batch <file.json>'); process.exit(2); }

const hashId = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003; return h % 256; };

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

const rows = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
const list = Array.isArray(rows) ? rows : (rows.records || []);
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const byUrl = new Map();
for (const r of data.records) if (r.url) byUrl.set(norm(r.url), r.id);
const byId = new Set(data.records.map(r => r.id));

const shards = new Map();
const touched = new Set();
let matched = 0, already = 0, updated = 0, unmatched = 0, empty = 0, skipped = 0;
const unmatchedSample = [];

for (const row of list) {
  const url = row.record_url || row.url || '';
  const abs = cleanAbstract(row.abstract || row.summary || '');
  if (!abs) { empty++; continue; }
  const id = byUrl.get(norm(url)) || (byId.has(row.id) ? row.id : null);
  if (!id) { unmatched++; if (unmatchedSample.length < 5) unmatchedSample.push(String(url).slice(0, 90)); continue; }
  matched++;
  const n = hashId(id);
  if (!shards.has(n)) {
    const f = path.join(ABS_DIR, n + '.json');
    shards.set(n, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  }
  const sh = shards.get(n);
  if (sh[id] === abs) { already++; continue; }
  if (sh[id] && sh[id].length > abs.length * 2) { skipped++; continue; } // don't replace a much longer existing abstract with a short one
  sh[id] = abs; updated++; touched.add(n);
}

const countAll = () => {
  let c = 0;
  for (const f of fs.readdirSync(ABS_DIR)) if (f.endsWith('.json')) c += Object.keys(JSON.parse(fs.readFileSync(path.join(ABS_DIR, f), 'utf8'))).length;
  return c;
};
const totalAbs = countAll();

const summary = { file: path.basename(batchPath), rows: list.length, matched, updated, unchanged: already, keptLonger: skipped, emptyAbstract: empty, unmatched, shardsTouched: touched.size, totalAbstractsBefore: totalAbs, dry: flag('dry') };
console.log(JSON.stringify(summary, null, 1));
if (unmatchedSample.length) console.log('unmatched sample:', unmatchedSample);

if (flag('dry')) { console.log('dry run — nothing written'); process.exit(0); }

for (const n of touched) fs.writeFileSync(path.join(ABS_DIR, n + '.json'), JSON.stringify(shards.get(n)));
console.log(`wrote ${touched.size} abstract shards | total abstracts now ${countAll()}`);

if (flag('push')) {
  const tokenFile = process.env.GITHUB_TOKEN_FILE || '/home/sandbox/.vault/github-token-mazazeek-deploy-953122/password';
  const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
  if (!token) { console.error('no github token — shards updated locally, not pushed'); process.exit(0); }
  const msg = `abstracts merge: +${updated} (${path.basename(batchPath)})`;
  execFileSync('git', ['add', 'data/abs'], { cwd: ROOT });
  execFileSync('git', ['-c', 'user.name=Al-Fihrist Bot', '-c', 'user.email=osamafwz@gmail.com', 'commit', '-q', '-m', msg], { cwd: ROOT });
  execFileSync('git', ['push', `https://x-access-token:${token}@github.com/osamafwz/alfihrist.git`, 'main'], { cwd: ROOT, stdio: 'inherit' });
  console.log('pushed: ' + msg);
}
