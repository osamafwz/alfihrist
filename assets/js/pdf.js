// Minimal, dependency-free PDF writer for record data sheets (Latin text).
// Builds a real .pdf file in the browser so one click downloads a file.
// Arabic content falls back to sheet.html (print) because core PDF fonts
// cannot shape Arabic.

const PAGE_W = 595.28;   // A4 pt
const PAGE_H = 841.89;
const M = 56;            // margin
const AR = /[\u0600-\u06FF]/;

// Rough Helvetica advance widths (pt per pt of size) — good enough for wrapping.
function widthOf(text, size, bold) {
  let w = 0;
  for (const ch of text) {
    if ('iljtfrI.,;:\'"|!'.includes(ch)) w += 0.30;
    else if ('mwMW'.includes(ch)) w += 0.83;
    else if (ch === ' ') w += 0.28;
    else if (ch >= 'A' && ch <= 'Z') w += 0.66;
    else w += 0.53;
  }
  return w * size * (bold ? 1.04 : 1);
}

function wrap(text, size, maxW, bold) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? cur + ' ' + word : word;
    if (widthOf(test, size, bold) <= maxW) cur = test;
    else {
      if (cur) lines.push(cur);
      if (widthOf(word, size, bold) > maxW) {
        let chunk = '';
        for (const ch of word) {
          if (widthOf(chunk + ch, size, bold) > maxW) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        }
        cur = chunk;
      } else cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

const esc = s => String(s == null ? '' : s)
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  // PDF core fonts are WinAnsi: fold the few chars we may hit
  .replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
  .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '');

export function hasArabic(...vals) {
  return vals.some(v => AR.test(String(v || '')));
}

export function buildRecordPdf(rec, abstract, meta) {
  const pages = [];
  let ops = [];
  let y = PAGE_H - M;

  const text = (s, size, bold, x = M, color = '0 0 0') => {
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(s)}) Tj ET`);
  };
  const newPage = () => {
    pages.push(ops.join('\n'));
    ops = [];
    y = PAGE_H - M;
  };
  const need = h => { if (y - h < M + 40) newPage(); };
  const para = (s, size, bold, gap = 4, indent = 0) => {
    for (const line of wrap(s, size, PAGE_W - 2 * M - indent, bold)) {
      need(size + gap);
      y -= size + gap;
      text(line, size, bold, M + indent);
    }
  };

  // header band
  ops.push(`0.071 0.133 0.290 rg ${M - 18} ${PAGE_H - M - 6} ${PAGE_W - 2 * M + 36} 3 re f`);
  y -= 10;
  para('AL-FIHRIST  |  Record data sheet', 10, true, 2);
  y -= 6;
  para('https://osamafwz.github.io/alfihrist/', 8, false, 2, 0);
  y -= 14;

  para(rec.title || '(no title)', 15, true, 6);
  if (rec.authors) para(rec.authors, 10.5, false, 4);
  y -= 8;

  const facts = [
    ['Journal / Conference', rec.journal],
    ['Year', rec.year],
    ['Pages', rec.pages],
    ['Volume / Issue', [rec.volume, rec.issue].filter(Boolean).join(' / ')],
    ['Type', rec.type],
    ['ISSN', rec.issn],
    ['Citations', rec.citations],
    ['DOI', rec.doi]
  ].filter(r => r[1]);

  for (const [k, v] of facts) {
    need(16);
    y -= 14;
    text(k, 9, true, M, '0.36 0.40 0.47');
    text(String(v), 10, false, M + 150);
    ops.push(`0.90 0.89 0.85 RG 0.6 w ${M} ${(y - 4).toFixed(2)} m ${PAGE_W - M} ${(y - 4).toFixed(2)} l S`);
  }

  if (abstract) {
    y -= 18;
    need(24);
    y -= 14;
    text('Abstract', 11.5, true);
    y -= 4;
    para(abstract, 10, false, 4);
  }

  y -= 14;
  need(40);
  ops.push(`0.90 0.89 0.85 RG 0.6 w ${M} ${(y + 4).toFixed(2)} m ${PAGE_W - M} ${(y + 4).toFixed(2)} l S`);
  y -= 10;
  const source = rec.landing || rec.url || (rec.doi ? 'https://doi.org/' + rec.doi : '');
  if (source) para('Source: ' + source, 8.5, false, 3);
  para('Al-Fihrist: https://osamafwz.github.io/alfihrist/  |  ' + (meta && meta.date ? meta.date : ''), 8.5, false, 3);

  pages.push(ops.join('\n'));

  // assemble
  const objects = [];
  const pageCount = pages.length;
  const kids = [];
  // 1 catalog, 2 pages, 3 F1, 4 F2, then per page: content + page object
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  let next = 5;
  for (let i = 0; i < pageCount; i++) {
    const contentId = next++;
    const pageId = next++;
    const stream = pages[i];
    objects[contentId] = `<< /Length ${BufferByteLength(stream)} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    kids.push(`${pageId} 0 R`);
  }
  objects[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${kids.join(' ')}] >>`;

  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i < objects.length; i++) {
    if (!objects[i]) continue;
    offsets[i] = BufferByteLength(out);
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefAt = BufferByteLength(out);
  const maxId = objects.length - 1;
  out += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= maxId; i++) {
    out += offsets[i] ? String(offsets[i]).padStart(10, '0') + ' 00000 n \n' : '0000000000 65535 f \n';
  }
  out += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return out;
}

// byte length of a latin1 string (our content is ASCII after escaping)
function BufferByteLength(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i) > 255 ? 2 : 1;
  return n;
}

export function pdfToBlob(pdfString) {
  const bytes = new Uint8Array(pdfString.length);
  for (let i = 0; i < pdfString.length; i++) bytes[i] = pdfString.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type: 'application/pdf' });
}

export function downloadRecordPdf(rec, abstract) {
  const pdf = buildRecordPdf(rec, abstract, { date: new Date().toISOString().slice(0, 10) });
  const url = URL.createObjectURL(pdfToBlob(pdf));
  const a = document.createElement('a');
  a.href = url;
  a.download = (String(rec.doi || rec.title || 'record').replace(/[^\w.\-]+/g, '_').slice(0, 80)) + '.pdf';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
}
