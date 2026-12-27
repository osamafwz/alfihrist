// يولّد صفحة رقيقة (stub) لكل ملف uni/<base>.html:
// نفس العنوان والوصف والـcanonical، والهيكل والسجلات تُبنى في المتصفح من data/uni/<base>.json
// الهدف: تقليص ٢.٥ جيجا HTML إلى ~٢٠٠ ميجا من غير تغيير أي رابط.
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'uni';
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const dryRun = process.argv.includes('--dry');

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.html'));
const targets = only.length ? files.filter(f => only.includes(f) || only.includes(path.basename(f, '.html'))) : files;

function pick(re, s, d = '') { const m = s.match(re); return m ? m[1] : d; }

let before = 0, after = 0, n = 0;
const sample = [];

for (const f of targets) {
  const p = path.join(DIR, f);
  // الأصل بيتقرا من نسخة git (قبل التحويل) عشان العنوان والمقدمة ما يضيعوش
  const origPath = path.join('/tmp/uniorig', DIR, f);
  const html = fs.readFileSync(fs.existsSync(origPath) ? origPath : p, 'utf8');
  before += Buffer.byteLength(html);
  const base = path.basename(f, '.html');
  const title = pick(/<title>([\s\S]*?)<\/title>/, html);
  const desc = pick(/<meta name="description" content="([^"]*)"/, html);
  const canon = pick(/<link rel="canonical" href="([^"]*)"/, html, 'https://osamafwz.github.io/alfihrist/uni/' + f);
  const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]*)"/g)].map(m => m[1]).join('|') || '../assets/css/theme.css';
  const name = pick(/<h1>([\s\S]*?)<\/h1>/, html).replace(/<[^>]+>/g, '').trim();
  const lead = pick(/<h1>[\s\S]*?<\/h1>\s*<p>([\s\S]*?)<\/p>/, html).replace(/<[^>]+>/g, '').trim();
  const metaBlock = pick(/<div class="meta">([\s\S]*?)<\/div>/, html);
  const meta = [...metaBlock.matchAll(/<span>([\s\S]*?)<\/span>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim()).filter(Boolean);

  const head = { name, lead, meta, m: fs.existsSync(path.join('data', 'uni', base + '.json')) ? 1 : 0 };
  const stub = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
    + '<meta name="theme-color" content="#F7F3EA"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canon}">`
    + `<link rel="icon" href="../assets/favicon.ico">${css.split('|').map(c => `<link rel="stylesheet" href="${c}">`).join('')}`
    + '<script src="../assets/js/site.js" defer></script><script src="../assets/js/page.js" defer></script>'
    + `<script type="module">import{mount}from'../assets/js/unipage.js';mount(${JSON.stringify(base)},${JSON.stringify(head)});</script>`
    + '</head><body><div id="uniApp"></div></body></html>';

  after += Buffer.byteLength(stub);
  n++;
  if (sample.length < 3) sample.push({ f, before: Buffer.byteLength(html), after: Buffer.byteLength(stub) });
  if (!dryRun) fs.writeFileSync(p + '.tmp', stub), fs.renameSync(p + '.tmp', p);
}

console.log(JSON.stringify({
  files: n, before_mb: +(before / 1048576).toFixed(1), after_mb: +(after / 1048576).toFixed(1),
  saved_mb: +((before - after) / 1048576).toFixed(1), dry: dryRun, sample
}, null, 1));
