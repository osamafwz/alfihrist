// يوحّد الهيدر في كل صفحات الجذر اللي مش بتتولد من build.mjs:
// نفس القالب build/partials/header.html + build/partials/nav.json.
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const NAV = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/partials/nav.json'), 'utf8'));
const TPL = fs.readFileSync(path.join(ROOT, 'build/partials/header.html'), 'utf8');
const FTPL = fs.readFileSync(path.join(ROOT, 'build/partials/footer.html'), 'utf8');
const SHARE = fs.readFileSync(path.join(ROOT, 'build/partials/share.html'), 'utf8');
const COUNT = (() => {
  try { const t = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/grand_total.json'), 'utf8')).total;
        if (t) return Number(t).toLocaleString('en-US'); } catch {}
  return process.argv[2] || '328,412';
})();

function render(rel, current) {
  const lab = (h, l, sh) => (sh ? `<span class="lbl-long">${l}</span><span class="lbl-short">${sh}</span>` : l);
  const links = NAV.map(([h, l, cls, sh]) => `<a href="${rel}${h}"${cls ? ` class="${cls}"` : ''}${current === h ? ' aria-current="page"' : ''}>${lab(h, l, sh)}</a>`).join('<span class="nav-sep" aria-hidden="true"></span>');
  return TPL.replace(/\{\{REL\}\}/g, rel).replace('{{NAV}}', links).replace('{{COUNT}}', COUNT);
}
function renderFooter(rel) {
  const links = NAV.map(([h, l]) => `<a href="${rel}${h}">${h === 'books.html' ? 'الكتب' : l}</a>`).join('');
  return FTPL.replace('{{SHARE}}', SHARE).replace(/\{\{REL\}\}/g, rel).replace('{{NAV}}', links).replace('{{TOTAL}}', COUNT).replace('{{DATE}}', process.argv[3] || '2026-12-14');
}

// مزامنة أرقام عائلة الرسائل في الصفحات الثابتة من data/stats.json
const STATS = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stats.json'), 'utf8')); } catch { return null; } })();
function syncThesesNumbers(s) {
  if (!STATS) return s;
  const n = Number(STATS.total || 0).toLocaleString('en-US');
  const u = Number(STATS.universities || 0).toLocaleString('en-US');
  const t = String(STATS.topics || 15);
  s = s.replace(/[\d,]+(?=\s*رسالة جامعية)/g, n);
  s = s.replace(/[\d,]+(?=\s*جامعة عربية)/g, u);
  s = s.replace(/(<div class="stat"><strong>)[\d,]+(<\/strong><span>رسالة في الفهرس)/g, '$1' + n + '$2');
  s = s.replace(/(<div class="stat"><strong>)[\d,]+(<\/strong><span>جامعة ومصدرًا)/g, '$1' + u + '$2');
  s = s.replace(/(<div class="stat"><strong>)[\d,]+(<\/strong><span>تخصصًا رئيسيًا)/g, '$1' + t + '$2');
  return s;
}

// admin.html وprint.html ملك المثبّت — ممنوع نلمسهم
const SKIP = new Set(['admin.html', 'print.html']);
// print.html مش بيتولّد من build.mjs: نزامن رقم «النسخة الحالية» بس من العدّاد، من غير ما نلمس الهيدر
try {
  const pp = path.join(ROOT, 'print.html');
  let ps = fs.readFileSync(pp, 'utf8');
  const pb = ps;
  ps = ps.replace(/(<h3>النسخة الحالية<\/h3><p>)[\d,]+( سجل في )/, '$1' + COUNT + '$2');
  if (ps !== pb) { fs.writeFileSync(pp, ps); console.log('print.html total synced ' + COUNT); }
} catch (e) { console.error('print.html sync failed', e.message); }

const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !SKIP.has(f));
let changed = 0;
for (const f of files) {
  const p = path.join(ROOT, f);
  let s = fs.readFileSync(p, 'utf8');
  const before = s;
  const hdr = render('', f);

  // الهيدر المنسّق .hdr (من build.mjs) هو الوحيد المسموح. أي نسخة قديمة .topbar بتتشال،
  // وإحنا مش بنضيف هيدر تاني لصفحة عندها .hdr أصلاً — ده اللي كان بيعمل هيدرين فوق بعض.
  if (/<header class="hdr"[\s\S]*?<\/header>/.test(s)) {
    s = s.replace(/<header class="topbar"[\s\S]*?<\/header>\s*/g, '');
  } else if (/<header class="topbar">[\s\S]*?<\/header>/.test(s)) {
    s = s.replace(/<header class="topbar">[\s\S]*?<\/header>/, () => hdr);
  } else {
    s = s.replace(/<body>\s*(<nav class="navlinks">[\s\S]*?<\/nav>)?/, () => '<body>\n' + hdr + '\n');
  }
  // الفوتر كمان من نفس القالب
  const ftr = renderFooter('');
  if (/<footer class="footer">[\s\S]*?<\/footer>/.test(s)) {
    s = s.replace(/<footer class="footer">[\s\S]*?<\/footer>/, () => ftr);
  }
  if (f === 'theses.html') s = syncThesesNumbers(s);
  if (s !== before) { fs.writeFileSync(p, s); changed++; }
}
console.log('header synced in', changed, 'of', files.length, 'root pages');
