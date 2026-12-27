#!/usr/bin/env node
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
const ROOT = path.resolve(import.meta.dirname, '..');
const MASTER = path.join(ROOT, 'data', 'master', 'theses.json.gz');
const OUT = path.join(ROOT, 'data', 'theses.json.gz');
const src = fs.existsSync(MASTER) ? MASTER : OUT;
const text = zlib.gunzipSync(fs.readFileSync(src)).toString('utf8');
const arrStart = text.indexOf('"records"');
const open = text.indexOf('[', arrStart);
const end = text.lastIndexOf(']');
const out = fs.createWriteStream(OUT + '.new');
out.write(text.slice(0, open + 1));
let i = open + 1, depth = 0, inStr = false, esc = false, elemStart = -1, kept = 0, dropped = 0, first = true;
for (; i < end; i++) {
  const c = text[i];
  if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
  if (c === '"') { inStr = true; if (elemStart < 0) elemStart = i; continue; }
  if (c === '{' || c === '[') { if (depth === 0 && c === '{') elemStart = i; depth++; continue; }
  if (c === '}' || c === ']') {
    depth--;
    if (depth === 0 && c === '}') {
      const raw = text.slice(elemStart, i + 1);
      const r = JSON.parse(raw);
      const ok = !!(r.download && String(r.download).trim()) || !!(r.abstract && String(r.abstract).trim());
      if (ok) { out.write((first ? '' : ',') + raw); first = false; kept++; } else dropped++;
      elemStart = -1;
    }
    continue;
  }
}
out.write(text.slice(end).replace(/"count"\s*:\s*\d+/, '"count":' + kept));
await new Promise((res, rej) => out.end(e => e ? rej(e) : res()));
await pipeline(fs.createReadStream(OUT + '.new'), zlib.createGzip({ level: 9 }), fs.createWriteStream(OUT + '.tmp'));
fs.renameSync(OUT + '.tmp', OUT);
fs.unlinkSync(OUT + '.new');
console.log(JSON.stringify({ kept, dropped }));
