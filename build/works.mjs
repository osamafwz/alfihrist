import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { norm } from '../assets/js/text.js';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const META = path.join(ROOT, 'data/books/meta');
const OUT = path.join(ROOT, 'data/books/work');
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.unlinkSync(path.join(OUT, f));

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decodeEnt = s => String(s || '').replace(/&[a-z#0-9]+;/gi, m => ENT[m.toLowerCase()] || ' ');
const cleanTitle = t => decodeEnt(t).replace(/[\s=:،,.;·\-–—]+$/u, '').trim();
const splitMain = t => { const m = cleanTitle(t).match(/^(.*?)\s*[:：]\s*(.+)$/); return m ? m[1].trim() : cleanTitle(t); };
const groupKey = (title, author) => {
  const tt = norm(splitMain(title)).replace(/\s+/g, '');
  const aa = norm(String(author || '').split(/[;,،]/)[0]).replace(/\s+/g, '');
  return (tt || norm(String(title || ''))) + '|' + aa;
};

function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
let rows = 0, works = 0, shards = 0; const all = new Set();
for (const f of fs.readdirSync(META)) {
  const p = path.join(META, f);
  const buf = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(p)) : fs.readFileSync(p);
  const data = JSON.parse(buf.toString('utf8'));
  const shard = f.split('.')[0];
  const arr = [];
  for (const b of data) {
    const title = Array.isArray(b) ? b[1] : b.title;
    const author = Array.isArray(b) ? b[2] : b.author;
    const k = groupKey(title, author);
    arr.push(hash32(k));   // مفتاح العمل عالمي (مش عدّاد لكل شظية)
  }
  fs.writeFileSync(path.join(OUT, shard + '.json'), JSON.stringify(arr));
  for (const v of arr) all.add(v);
  rows += data.length; shards++;
}
console.log('works index:', rows, 'rows,', all.size, 'works,', shards, 'shards');
