#!/usr/bin/env node
/**
 * إدخال سجلات رسائل جاهزة (بمعرّفات محددة) في data/theses.json.gz
 *   node build/theses-insert.mjs records.json
 *
 * السجلات ملف JSON مصفوفة، وكل سجل فيه id + نفس حقول سجلات الرسائل.
 * بيمتنع عن أي id موجود بالفعل، وبيضيف الباقي في آخر المصفوفة.
 * منخفض الذاكرة: بيكتب الناتج على أجزاء من غير JSON.parse للملف كله.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const ROOT = path.resolve(import.meta.dirname, '..');
const THESES = path.join(ROOT, 'data', 'master', 'theses.json.gz');
const src = process.argv[2];
if (!src) { console.error('usage: theses-insert.mjs records.json'); process.exit(2); }

const incoming = JSON.parse(fs.readFileSync(src, 'utf8'));
if (!Array.isArray(incoming)) { console.error('records file must be a JSON array'); process.exit(2); }

// المعرّفات الموجودة: مسح خفيف على النص
const text = zlib.gunzipSync(fs.readFileSync(THESES)).toString('utf8');
const arrStart = text.indexOf('"records"');
const open = text.indexOf('[', arrStart);
const existing = new Set();
{
  const re = /"id":"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(text)) !== null) existing.add(m[1]);
}

const fresh = [];
const skipped = [];
for (const r of incoming) {
  if (!r || !r.id) continue;
  if (existing.has(r.id)) { skipped.push(r.id); continue; }
  existing.add(r.id);
  fresh.push(r);
}
if (!fresh.length) { console.log(JSON.stringify({ added: 0, skipped: skipped.length })); process.exit(0); }

// نهاية المصفوفة: آخر ']' في الملف
const end = text.lastIndexOf(']');
if (end < 0) { console.error('no closing bracket'); process.exit(3); }

const head = text.slice(0, open + 1);
const bodyLen = end - (open + 1);
const headCountMatch = head.match(/"count"\s*:\s*(\d+)/);
const prevCount = headCountMatch ? parseInt(headCountMatch[1], 10) : 0;
const newHead = headCountMatch ? head.replace(/"count"\s*:\s*\d+/, '"count":' + (prevCount + fresh.length)) : head;

const tmp = THESES + '.new';
const out = fs.createWriteStream(tmp);
const CH = 32 * 1024 * 1024;
let pos = open + 1;
let first = true;
const lastChar = bodyLen > 0 ? text[end - 1] : '[';
const bodyHasRecords = bodyLen > 0 && lastChar !== '[' && lastChar !== ' ';
const chunks = [newHead];
// نكتب الجسم على أجزاء
out.write(newHead);
while (pos < end) {
  const stop = Math.min(pos + CH, end);
  out.write(text.slice(pos, stop));
  pos = stop;
}
out.write((bodyHasRecords ? ',' : '') + fresh.map(r => JSON.stringify(r)).join(','));
out.write(text.slice(end));
await new Promise((res, rej) => { out.end(err => err ? rej(err) : res()); });

await pipeline(fs.createReadStream(tmp), zlib.createGzip({ level: 9 }), fs.createWriteStream(THESES + '.tmp'));
fs.renameSync(THESES + '.tmp', THESES);
fs.unlinkSync(tmp);
console.log(JSON.stringify({ added: fresh.length, skipped: skipped.length, count: prevCount + fresh.length }));
