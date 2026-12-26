// يولّد assets/css/theme.css من design-tokens.json
// أي توكن جديد في الملف بيظهر في theme.css وفي صفحة الكنترول تلقائيًا.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const tokensFile = path.join(ROOT, 'design-tokens.json');
const outFile = path.join(ROOT, 'assets/css/theme.css');

const data = JSON.parse(fs.readFileSync(tokensFile, 'utf8'));

// متغيرات ثابتة (مش معروضة في الكنترول) — قيم الموقع الحالية
const CONSTS = {
  '--p2': '#EFE9DC', '--p3': '#E6DEC9', '--mute': '#889A91', '--lnd': '#C6BBA2',
  '--em2': '#124536', '--ems': '#E2EFE9', '--br2': '#9A6E18', '--brs': '#F6ECD4',
  '--rust': '#A6422A', '--rusts': '#F1E4DE', '--blue': '#35578A', '--blues': '#E4EAF4',
  '--purple': '#5B4394', '--purples': '#EAE5F3',
  '--sh': '0 2px 10px rgba(20,38,31,.07)',
  '--sh2': '0 4px 14px rgba(20,38,31,.08),0 12px 30px rgba(20,38,31,.06)',
  '--fm': 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
  '--wrap-pad': '26px',
  '--h1-size': 'clamp(34px,4.4vw,52px)', '--h1-lh': '1.25',
  '--hdesc-size': '15.5px', '--hdesc-lh': '1.9',
  '--sc-pad-y': '14px', '--sc-pad-x': '15px', '--sc-radius': '13px'
};

function value(t) {
  const v = t.def;
  if (t.type === 'px') return v + 'px';
  if (t.type === 'num') return v + (t.unit || '');
  return v;
}

const lines = [':root{'];
for (const sec of data.sections) {
  lines.push('  /* ' + sec.title + ' */');
  for (const t of sec.tokens) { if (!t.k.startsWith('--')) continue; lines.push('  ' + t.k + ':' + value(t) + ';'); }
}
lines.push('  /* ثوابت */');
for (const [k, v] of Object.entries(CONSTS)) lines.push('  ' + k + ':' + v + ';');
lines.push('  --search-max:var(--search-w);');
lines.push('}');

fs.writeFileSync(outFile, lines.join('\n') + '\n');
const count = data.sections.reduce((n, s) => n + s.tokens.filter(t => t.k.startsWith('--')).length, 0);
console.log('theme.css: ' + count + ' توكن في ' + data.sections.length + ' أقسام');
