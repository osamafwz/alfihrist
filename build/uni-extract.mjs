// يستخرج سجلات الصفحة الأولى من HTML الصفحة الأصلية (الكروت الحقيقية فقط، قبل أي <script>)
import fs from 'node:fs';
import path from 'node:path';

const unesc = s => String(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const txt = h => unesc(String(h).replace(/<[^>]+>/g, '')).trim();

export function pageOne(html) {
  const b = html.indexOf('<body');
  const cut = html.indexOf('<script', b > 0 ? b : 0);
  const body = html.slice(b > 0 ? b : 0, cut > 0 ? cut : html.length);
  const out = [];
  const re = /<article class="card">([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(body))) {
    const c = m[1];
    const id = (/href="\.\.\/thesis\.html\?id=([^"]+)"/.exec(c) || [])[1];
    if (!id) continue;
    const title = (/dir="auto">([\s\S]*?)<\/a>/.exec(c) || [])[1] || '';
    const author = (/<span class="a">([\s\S]*?)<\/span>/.exec(c) || [])[1] || '';
    const badges = [...c.matchAll(/<span class="b [^"]*">([\s\S]*?)<\/span>/g)].map(x => txt(x[1]));
    const cm = (/<div class="cm">([\s\S]*?)<\/div>/.exec(c) || [])[1] || '';
    const spans = [...cm.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map(x => txt(x[1]));
    const abs = (/<p class="cab">([\s\S]*?)<\/p>/.exec(c) || [])[1] || '';
    const src = (/<b>([\s\S]*?)<\/b>/.exec(c) || [])[1] || '';
    out.push([
      decodeURIComponent(id), txt(title), txt(author),
      spans[1] || '', spans[2] || '',
      badges[1] || '', badges[2] || '', badges[0] || '',
      txt(abs), txt(src)
    ]);
  }
  return out;
}

if (process.argv[1].endsWith('uni-extract.mjs')) {
  const files = process.argv.slice(2);
  let n = 0, recs = 0;
  for (const f of files) {
    const html = fs.readFileSync(path.join('uni', f), 'utf8');
    const base = path.basename(f, '.html');
    const p1 = pageOne(html);
    const p = path.join('data/uni', base + '.json');
    let data = {};
    if (fs.existsSync(p)) { try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { data = {}; } }
    data['1'] = p1;
    fs.mkdirSync('data/uni', { recursive: true });
    fs.writeFileSync(p, JSON.stringify(data));
    n++; recs += p1.length;
  }
  console.log(JSON.stringify({ files: n, page1_records: recs }));
}
