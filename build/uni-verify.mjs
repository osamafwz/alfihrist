// يقارن سجلات صفحة الجامعة الأصلية (HTML) بسجلات ملف بياناتها (data/uni/<base>.json)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const unesc = s => String(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = h => unesc(h.replace(/<[^>]+>/g, '')).trim();

export function recordsFromHtml(html) {
  const out = [];
  const re = /<article class="card">([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(html))) {
    const c = m[1];
    const id = (/href="\.\.\/thesis\.html\?id=([^"]+)"/.exec(c) || [])[1] || '';
    const title = (/<h4 class="ct">[\s\S]*?dir="auto">([\s\S]*?)<\/a>/.exec(c) || [])[1] || '';
    const author = (/<span class="a">([\s\S]*?)<\/span>/.exec(c) || [])[1] || '';
    const year = (/<div class="cm">[\s\S]*?<span>(\d{4})<\/span>/.exec(c) || [])[1] || '';
    out.push({ id: decodeURIComponent(id), title: text(title), author: text(author), year });
  }
  return out;
}

export function loadData(base) {
  const p = path.join('data/uni', base + '.json');
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

if (process.argv[1].endsWith('uni-verify.mjs')) {
  const files = process.argv.slice(2);
  const report = [];
  for (const f of files) {
    const html = fs.readFileSync(path.join('uni', f), 'utf8');
    const base = path.basename(f, '.html');
    const htmlRecs = recordsFromHtml(html);
    const data = loadData(base);
    let dataRecs = [];
    if (data) for (const k of Object.keys(data).sort((a, b) => Number(a) - Number(b))) for (const r of data[k]) dataRecs.push({ id: r[0], title: r[1], author: r[2], year: r[4] });
    const same = htmlRecs.length === dataRecs.length && htmlRecs.every((r, i) => r.id === dataRecs[i].id && r.title === dataRecs[i].title);
    report.push({
      file: f, has_data: !!data, html_n: htmlRecs.length, data_n: dataRecs.length,
      identical: same,
      html_first: htmlRecs.slice(0, 2).map(r => r.id),
      data_first: dataRecs.slice(0, 2).map(r => r.id)
    });
  }
  console.log(JSON.stringify(report, null, 1));
}
