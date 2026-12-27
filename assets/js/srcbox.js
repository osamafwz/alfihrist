// مربع «مصدر الملف» — نص فقط، بدون أي رابط.
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function srcChip(label) {
  const v = String(label == null ? '' : label).trim();
  if (!v) return '';
  return '<span class="src-chip">مصدر الملف: <b><bdi>' + esc(v) + '</bdi></b></span>';
}

// جهة الملف من هوست رابط التحميل نفسه (لا تُؤخذ من أي مكان آخر).
const HOSTS = [
  [/\.ekb\.eg$/, 'بنك المعرفة المصري'],
  [/ieee\.org$/, 'IEEE'],
  [/arxiv\.org$/, 'arXiv'],
  [/\.nih\.gov$/, 'PubMed Central']
];

export function pdfSourceLabel(url) {
  const s = String(url == null ? '' : url).trim();
  if (!s) return '';
  try {
    const h = new URL(s, location.href).hostname.toLowerCase();
    for (const [re, name] of HOSTS) if (re.test(h)) return name;
  } catch (e) { /* رابط غير صالح */ }
  return '';
}
