#!/usr/bin/env node
/**
 * دمج تصنيف الوكلاء (data/classify) في سجلات الرسائل — نسخة منخفضة الذاكرة.
 *
 * نفس قواعد merge-classify.mjs (السجل الأصلي بيفوز، بنملّي الفراغ بس،
 * وبنعدّ التعارضات)، لكن بدل ما نعمل JSON.parse للملف كله، بنقرأ مصفوفة
 * records سجل سجل ونكتب الناتج على القرص بالتدريج.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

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

// تصفير ملفات الوسيطة قبل كل تشغيل (منع تكرار السجلات)
for (const f of ['/tmp/theses.body.json', '/tmp/theses.body.json.head', '/tmp/theses.body.json.tail', '/tmp/theses.body.json.last', '/tmp/theses.new.json']) {
  try { fs.unlinkSync(f); } catch {}
}
const text = zlib.gunzipSync(fs.readFileSync(THESES)).toString('utf8');
const arrStart = text.indexOf('"records"');
if (arrStart < 0) { console.error('no records array'); process.exit(3); }
const open = text.indexOf('[', arrStart);
// مسح المصفوفة: كل عنصر على مستوى واحد جوه الـ array
let i = open + 1, depth = 0, inStr = false, esc = false, elemStart = -1, count = 0;
const parts = [];
let filled = 0, conflicts = 0, missing = 0;
const conflictSample = [];

const matched = new Set();
function apply(r) {
  const fields = map.get(r.id);
  if (!fields) return;
  matched.add(r.id);
  for (const k of FIELDS) {
    const v = fields[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    const cur = r[k];
    const curEmpty = cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && !cur.length);
    if (curEmpty) { r[k] = v; filled++; }
    else if (String(cur).trim() !== String(v).trim()) {
      conflicts++;
      if (conflictSample.length < 5) conflictSample.push({ id: r.id, field: k, kept: String(cur).slice(0, 40), agent: String(v).slice(0, 40) });
    }
  }
  if (fields.needs_review && typeof fields.needs_review === 'object') {
    r.needs_review = { ...(r.needs_review || {}), ...fields.needs_review };
  }
}

let end = -1;
for (; i < text.length; i++) {
  const c = text[i];
  if (inStr) {
    if (esc) { esc = false; continue; }
    if (c === '\\') { esc = true; continue; }
    if (c === '"') inStr = false;
    continue;
  }
  if (c === '"') { inStr = true; if (elemStart < 0) elemStart = i; continue; }
  if (c === '{' || c === '[') { if (depth === 0 && c === '{') elemStart = i; depth++; continue; }
  if (c === '}' || c === ']') {
    if (depth === 0 && c === ']') { end = i; break; }
    depth--;
    if (depth === 0 && c === '}') {
      const rec = JSON.parse(text.slice(elemStart, i + 1));
      if (rec && typeof rec.id === 'string') { apply(rec); count++; }
      parts.push(JSON.stringify(rec));
      if (parts.length >= 2000) {
        fs.appendFileSync('/tmp/theses.body.json', parts.join(',') + ',');
        parts.length = 0;
      }
      elemStart = -1;
    }
    continue;
  }
}

if (end < 0) { console.error('unterminated records array'); process.exit(4); }
missing = map.size - matched.size;

const bodyPath = '/tmp/theses.body.json';
let head = text.slice(0, open + 1).replace(/"count"\s*:\s*\d+/, '"count":' + count);
fs.writeFileSync(bodyPath + '.head', head);
fs.writeFileSync(bodyPath + '.tail', text.slice(end));
let body = '';
if (parts.length) body = parts.join(',');
fs.writeFileSync(bodyPath + '.last', body);
// تجميع الملف النهائي ثم ضغطه
const tmpJson = '/tmp/theses.new.json';
fs.writeFileSync(tmpJson, head);
const rs = [bodyPath + '.head', bodyPath, bodyPath + '.last', bodyPath + '.tail'];
const lastChunk = fs.existsSync(bodyPath + '.last') ? fs.readFileSync(bodyPath + '.last') : Buffer.alloc(0);
if (fs.existsSync(bodyPath)) {
  let chunk = fs.readFileSync(bodyPath);
  // الـ body بينتهي بفاصلة؛ لو مفيش سجل أخير نشيلها، ولو فيه بنسيبها
  if (!lastChunk.length && chunk.length && chunk[chunk.length - 1] === 44) chunk = chunk.slice(0, -1);
  fs.appendFileSync(tmpJson, chunk);
}
if (lastChunk.length) fs.appendFileSync(tmpJson, lastChunk);
fs.appendFileSync(tmpJson, fs.readFileSync(bodyPath + '.tail'));

await pipeline(fs.createReadStream(tmpJson), zlib.createGzip({ level: 9 }), fs.createWriteStream(THESES + '.tmp'));
fs.renameSync(THESES + '.tmp', THESES);

try {
  const logPath = path.join(ROOT, 'data', 'agent-conflicts.json');
  let log = {};
  try { log = JSON.parse(fs.readFileSync(logPath, 'utf8')); } catch {}
  log.classify = { at: new Date().toISOString(), conflicts, sample: conflictSample };
  fs.writeFileSync(logPath, JSON.stringify(log, null, 1));
} catch {}

console.log('classify-merge: ' + JSON.stringify({ files: map.size, records: count, filled, conflicts, missing, conflictSample }));
