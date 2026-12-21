#!/usr/bin/env node
/**
 * دمج تصنيف الوكلاء (data/classify) في سجلات الرسائل.
 *
 * بايثون مابيقدرش يحمّل data/theses.json.gz كامل (بيتقتل من قلة الذاكرة)،
 * فالدمج هنا في Node اللي بيشتغل بذاكرة أقل للـJSON.
 *
 * القاعدة: السجل الأصلي بيفوز على أي قيمة موجودة، بنملّي الفراغ بس،
 * وبنعدّ التعارضات في التقرير.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const THESES = path.join(ROOT, 'data', 'theses.json.gz');
const DIR = path.join(ROOT, 'data', 'classify');
const FIELDS = ['language', 'college', 'department', 'isced', 'year', 'degree', 'topic', 'subjects'];

function readDir(dir) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const fn of fs.readdirSync(dir)) {
    const p = path.join(dir, fn);
    let txt = '';
    try {
      txt = fn.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(p)).toString('utf8') : fs.readFileSync(p, 'utf8');
    } catch { continue; }
    txt = txt.trim();
    if (!txt) continue;
    if (txt.startsWith('{')) {
      try {
        const d = JSON.parse(txt);
        if (d && typeof d === 'object' && !Array.isArray(d)) {
          if (typeof d.id === 'string') {
            const { id, ...rest } = d;
            out.set(id, rest);
            continue;
          }
          for (const [k, v] of Object.entries(d)) {
            if (v && typeof v === 'object' && !Array.isArray(v)) out.set(k, v);
          }
          continue;
        }
      } catch { /* fallthrough to JSONL */ }
    }
    for (const line of txt.split('\n')) {
      const s = line.trim();
      if (!s) continue;
      try {
        const r = JSON.parse(s);
        if (r && typeof r.id === 'string') {
          const { id, ...rest } = r;
          out.set(id, rest);
        }
      } catch { /* skip bad line */ }
    }
  }
  return out;
}

const map = readDir(DIR);
if (!map.size) { console.log('classify-merge: no agent files'); process.exit(0); }

const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(THESES)).toString('utf8'));
const byId = new Map(doc.records.map(r => [r.id, r]));
let filled = 0, conflicts = 0, missing = 0;
const conflictSample = [];

for (const [id, fields] of map) {
  const r = byId.get(id);
  if (!r) { missing++; continue; }
  for (const k of FIELDS) {
    const v = fields[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    const cur = r[k];
    const curEmpty = cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && !cur.length);
    if (curEmpty) { r[k] = v; filled++; }
    else if (String(cur).trim() !== String(v).trim()) {
      conflicts++;
      if (conflictSample.length < 5) conflictSample.push({ id, field: k, kept: String(cur).slice(0, 40), agent: String(v).slice(0, 40) });
    }
  }
  if (fields.needs_review && typeof fields.needs_review === 'object') {
    r.needs_review = { ...(r.needs_review || {}), ...fields.needs_review };
  }
}

doc.meta = { ...(doc.meta || {}), count: doc.records.length };
fs.writeFileSync(THESES, zlib.gzipSync(Buffer.from(JSON.stringify(doc))));
// سجل التعارضات للمراجعة (الأصل بيفوز دايمًا)
try {
  const logPath = path.join(ROOT, 'data', 'agent-conflicts.json');
  let log = {};
  try { log = JSON.parse(fs.readFileSync(logPath, 'utf8')); } catch {}
  log.classify = { at: new Date().toISOString(), conflicts, sample: conflictSample };
  fs.writeFileSync(logPath, JSON.stringify(log, null, 1));
} catch {}

console.log('classify-merge: ' + JSON.stringify({ files: map.size, records: doc.records.length, filled, conflicts, missing, conflictSample }, null, 0));
