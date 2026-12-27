// Record data sheet -> real PDF, one click, no print dialog.
// Pages are drawn on a canvas with the site's own fonts (so Arabic shapes
// correctly) and embedded as JPEG images in a hand-built PDF.

const A4 = { w: 595.28, h: 841.89 };          // pt
const SCALE = 3;                               // px per pt (3x = crisp text in the PDF)
const PW = Math.round(A4.w * SCALE);
const PH = Math.round(A4.h * SCALE);
const M = 42 * SCALE;
const AR = /[\u0600-\u06FF]/;
const NAVY = '#12224a';
const GOLD = '#c9a227';
const INK = '#16233a';
const MUTED = '#5b6478';
const LINE = '#e6e3d8';
const FONT_AR = "'Plex Arabic', 'Amiri', system-ui, sans-serif";

function font(size, weight = 400) {
  return `${weight} ${size * SCALE}px ${FONT_AR}`;
}

function isArabic(s) {
  return AR.test(String(s || ''));
}

class Sheet {
  constructor() {
    this.pages = [];
    this.canvas = null;
    this.ctx = null;
    this.y = 0;
    this.newPage();
  }

  newPage() {
    const c = document.createElement('canvas');
    c.width = PW;
    c.height = PH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PW, PH);
    this.pages.push(c);
    this.canvas = c;
    this.ctx = ctx;
    this.y = M;
  }

  ensure(h) {
    if (this.y + h > PH - M - 30 * SCALE) this.newPage();
  }

  // draw one logical line, direction-aware
  line(text, { size = 11, weight = 400, color = INK, x = null, align = null, gap = 6 } = {}) {
    const h = size * SCALE * 1.5;
    this.ensure(h);
    const ctx = this.ctx;
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    this.y += h;
    const rtl = isArabic(text);
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = align || (rtl ? 'right' : 'left');
    const px = x === null ? (rtl ? PW - M : M) : x;
    ctx.fillText(String(text), px, this.y - size * SCALE * 0.35);
    this.y += gap * SCALE * 0.4;
  }

  paragraph(text, { size = 10.5, color = INK, weight = 400, lead = 1.9 } = {}) {
    let ctx = this.ctx;
    ctx.font = font(size, weight);
    const maxW = PW - 2 * M;
    for (const para of String(text || '').split(/\n+/)) {
      const words = para.split(/\s+/).filter(Boolean);
      let cur = '';
      const rtl = isArabic(para);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      const flush = () => {
        if (!cur) return;
        const h = size * SCALE * lead;
        this.ensure(h);
        ctx = this.ctx;                 // ensure() may have opened a new page
        ctx.font = font(size, weight);
        ctx.fillStyle = color;
        ctx.direction = rtl ? 'rtl' : 'ltr';
        ctx.textAlign = rtl ? 'right' : 'left';
        this.y += h;
        ctx.fillText(cur, rtl ? PW - M : M, this.y - size * SCALE * 0.4);
        cur = '';
      };
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width <= maxW) cur = test;
        else { flush(); cur = w; }
      }
      flush();
      this.y += size * SCALE * 0.5;
    }
  }

  rule(color = LINE, width = 1) {
    const ctx = this.ctx;
    this.ensure(8 * SCALE);
    this.y += 6 * SCALE;
    ctx.strokeStyle = color;
    ctx.lineWidth = width * SCALE;
    ctx.beginPath();
    ctx.moveTo(M, this.y);
    ctx.lineTo(PW - M, this.y);
    ctx.stroke();
    this.y += 4 * SCALE;
  }

  header() {
    const ctx = this.ctx;
    const h = 76 * SCALE;
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, PW, h);
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, h, PW, 3 * SCALE);

    // gold mark (book icon, same idea as the site header)
    const bw = 16 * SCALE, bh = 22 * SCALE;
    const bx = PW - M - bw, by = 20 * SCALE;
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(bx, by, bw, bh, 3 * SCALE); ctx.fill(); }
    else { ctx.fillRect(bx, by, bw, bh); }
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 1.6 * SCALE;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(bx + 4 * SCALE, by + i * 5 * SCALE);
      ctx.lineTo(bx + bw - 4 * SCALE, by + i * 5 * SCALE);
      ctx.stroke();
    }

    // wordmark: drawn as text with the site font at 3x, so it stays sharp
    ctx.font = font(23, 700);
    ctx.fillStyle = '#ffffff';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('الفهرست', bx - 7 * SCALE, 40 * SCALE);
    ctx.font = font(7.5, 600);
    ctx.fillStyle = GOLD;
    ctx.textAlign = 'right';
    ctx.direction = 'ltr';
    if ('letterSpacing' in ctx) ctx.letterSpacing = (1.6 * SCALE) + 'px';
    ctx.fillText('ALFIHRIST', bx - 7 * SCALE, 52 * SCALE);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.textAlign = 'left';
    ctx.font = font(9, 600);
    ctx.fillStyle = '#e8edf6';
    ctx.fillText('ورقة بيانات سجل', M, 32 * SCALE);
    ctx.font = font(8, 400);
    ctx.fillStyle = '#9fb0cc';
    ctx.fillText('Record data sheet', M, 44 * SCALE);
    ctx.fillStyle = '#8fa0bd';
    ctx.fillText('https://osamafwz.github.io/alfihrist/', M, 58 * SCALE);
    this.y = h + 26 * SCALE;
  }

  footer(text) {
    const ctx = this.ctx;
    const base = PH - M + 10 * SCALE;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = SCALE;
    ctx.beginPath();
    ctx.moveTo(M, base - 18 * SCALE);
    ctx.lineTo(PW - M, base - 18 * SCALE);
    ctx.stroke();
    ctx.font = font(7.5, 400);
    ctx.fillStyle = MUTED;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(text, M, base);
  }

  row(labelAr, labelEn, value) {
    const size = 10;
    let ctx = this.ctx;
    ctx.font = font(size, 400);
    const maxW = PW - 2 * M - 150 * SCALE;
    const wrapped = [];
    let cur = '';
    for (const w of String(value).split(/\s+/)) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW) cur = test;
      else { if (cur) wrapped.push(cur); cur = w; }
    }
    if (cur) wrapped.push(cur);
    this.ensure((wrapped.length || 1) * 14 * SCALE + 34 * SCALE);
    ctx = this.ctx;
    const top = this.y + 12 * SCALE;
    ctx.font = font(9.5, 600);
    ctx.fillStyle = MUTED;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText(labelAr, PW - M, top);
    ctx.font = font(7, 400);
    ctx.fillStyle = '#9aa2b1';
    ctx.direction = 'ltr';
    ctx.fillText(labelEn, PW - M, top + 10 * SCALE);
    let yy = top + 22 * SCALE;
    ctx.font = font(size, 400);
    ctx.fillStyle = INK;
    for (const ln of wrapped) {
      const rtl = isArabic(ln);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillText(ln, rtl ? PW - M : M, yy);
      yy += 14 * SCALE;
      if (yy > PH - M - 40 * SCALE) break;
    }
    this.y = yy + 4 * SCALE;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = SCALE;
    ctx.beginPath();
    ctx.moveTo(M, this.y);
    ctx.lineTo(PW - M, this.y);
    ctx.stroke();
  }

}

export async function renderSheet(rec, abstract, site) {
  if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch {} }
  const s = new Sheet();
  s.header();
  s.paragraph(rec.title || '', { size: 15, weight: 700, lead: 1.5 });
  s.y += 4 * SCALE;
  if (rec.authors) s.paragraph(rec.authors, { size: 10.5, color: '#2c5f4f' });
  s.y += 6 * SCALE;
  const sane = (k, v) => {
    const t = String(v == null ? '' : v).trim();
    if (!t) return false;
    if (/^0\s*[-–]\s*0$/.test(t) || /^0+$/.test(t)) return false;
    if (k === 'السنة' || k === 'تاريخ النشر') {
      const y = parseInt((t.match(/\d{4}/) || [t])[0], 10);
      if (Number.isFinite(y) && (y < 1000 || y > 2026)) return false;
    }
    return true;
  };
  const rows = [
    ['المؤلف', 'Author', rec.author || rec.authors],
    ['الناشر', 'Publisher', rec.publisher],
    ['مكان النشر', 'Place', rec.place],
    ['تاريخ النشر', 'Date', rec.date],
    ['السنة', 'Year', rec.year],
    ['اللغة', 'Language', rec.language],
    ['الموضوع', 'Subject', rec.subject],
    ['عدد الصفحات', 'Pages', rec.pages],
    ['المكتبة المزوّدة', 'Provider', rec.provider],
    ['المعرّف', 'Identifier', rec.id || rec.handle],
    ['المجلة أو المؤتمر', 'Journal / Conference', rec.journal],
    ['المجلد / العدد', 'Volume / Issue', [rec.volume, rec.issue].filter(Boolean).join(' / ')],
    ['النوع', 'Type', rec.type],
    ['ISSN', 'ISSN', rec.issn],
    ['الاستشهادات', 'Citations', rec.citations],
    ['المعرّف الرقمي', 'DOI', rec.doi]
  ].filter(r => sane(r[0], r[2]));
  for (const [ar, en, v] of rows) s.row(ar, en, v);
  if (abstract) {
    s.y += 10 * SCALE;
    s.line('الملخص', { size: 12, weight: 700, color: NAVY, gap: 4 });
    s.paragraph(abstract, { size: 10.5 });
  }
  const src = rec.landing || rec.url || rec.handle || (rec.doi ? 'https://doi.org/' + rec.doi : '');
  if (src) { s.y += 8 * SCALE; s.line('المصدر: ' + src, { size: 8.5, color: MUTED }); }
  for (let i = 0; i < s.pages.length; i++) {
    const prev = s.ctx;
    s.ctx = s.pages[i].getContext('2d');
    s.footer(`${site || 'https://osamafwz.github.io/alfihrist/'}  ·  page ${i + 1} / ${s.pages.length}`);
    s.ctx = prev;
  }
  return s.pages.map(c => c.toDataURL('image/jpeg', 0.93));
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(chunks) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

const enc = new TextEncoder();
const S = s => enc.encode(s);

export function imagesToPdf(jpegs) {
  const chunks = [];
  const offsets = [];
  let len = 0;
  const push = u8 => { chunks.push(u8); len += u8.length; };
  push(S('%PDF-1.4\n'));
  const obj = (id, body, streamBytes) => {
    offsets[id] = len;
    push(S(`${id} 0 obj\n${body}\n`));
    if (streamBytes) { push(S('stream\n')); push(streamBytes); push(S('\nendstream\n')); }
    push(S('endobj\n'));
  };
  const n = jpegs.length;
  // 1 catalog, 2 pages, then per page: page obj, content obj, image obj
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const kids = [];
  let id = 3;
  for (let i = 0; i < n; i++) {
    const pageId = id++, contentId = id++, imgId = id++;
    kids.push(`${pageId} 0 R`);
    const img = b64ToBytes(jpegs[i].split(',')[1]);
    obj(imgId, `<< /Type /XObject /Subtype /Image /Width ${PW} /Height ${PH} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>`, img);
    const content = `q ${A4.w.toFixed(2)} 0 0 ${A4.h.toFixed(2)} 0 0 cm /Im0 Do Q`;
    obj(contentId, `<< /Length ${content.length} >>`, S(content));
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w.toFixed(2)} ${A4.h.toFixed(2)}] `
      + `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`);
  }
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${kids.join(' ')}] >>`);
  const xrefAt = len;
  const max = id - 1;
  let xref = `xref\n0 ${max + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= max; i++) {
    xref += String(offsets[i] || 0).padStart(10, '0') + ' 00000 n \n';
  }
  push(S(xref));
  push(S(`trailer\n<< /Size ${max + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));
  return concat(chunks);
}

export async function downloadRecordPdf(rec, abstract) {
  const jpegs = await renderSheet(rec, abstract);
  const bytes = imagesToPdf(jpegs);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (String(rec.doi || rec.title || 'record').replace(/[^\w.\-]+/g, '_').slice(0, 80)) + '.pdf';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
}
