// تحميل سجل كتاب واحد + مجموعة كتب من نفس المكتبة، من شرائح data/books/meta.
import { loadJSON } from './gz.js';
import { md5hex } from './md5.js';
export function decodeEnt(v) {
  let t = String(v == null ? '' : v);
  const named = { amp: '&', quot: '"', apos: "'", nbsp: '\u00a0', lt: '<', gt: '>' };
  for (let pass = 0; pass < 5; pass++) {
    const before = t;
    t = t.replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } });
    t = t.replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch (e) { return m; } });
    t = t.replace(/&(amp|quot|apos|nbsp|lt|gt);/gi, (m, n) => named[n.toLowerCase()]);
    if (t === before) break;
  }
  return t;
}
export const esc = s => decodeEnt(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nf = n => Number(n || 0).toLocaleString('en-US');
const FIELDS = ['id', 'title', 'author', 'publisher', 'place', 'date', 'language', 'pages', 'subject', 'handle', 'pdfLo', 'pdfHi', 'provider', 'sizes', 'fileKind'];

// نوع الملف: 'images' معناها ملف السجل صور مش PDF (بالحرف من بيانات الدمج).
// لو الحقل فاضي، بنعتبره PDF إلا لو الرابط نفسه رابط صورة (IIIF أو امتداد صورة).
const IMG_URL = /(?:iiif[^/]*\/image\/|\.(?:jpe?g|png|tiff?|gif|jp2|jxl)(?:[?#]|$))/i;
export function isImagesFile(b) {
  if (!b) return false;
  const k = String(b.fileKind || '').trim().toLowerCase();
  if (k) return k === 'images' || k === 'image' || k === 'img';
  return IMG_URL.test(String(b.pdfLo || b.pdfHi || ''));
}
// نص زرار الملف: صور → «تحميل الصور»، غير كده النص اللي بيتحدد (الافتراضي «تحميل PDF»)
export function fileLabel(b, pdfText) {
  return isImagesFile(b) ? 'تحميل الصور' : (pdfText || 'تحميل PDF');
}

const load = loadJSON;

// نفس حماية صفحة الكتب: عنوان تالف من المصدر («للتحميل اضغط هنا»…) بنحاول نستخرجه من اسم ملف الـPDF
const JUNK_TITLE = /^(للتحميل\s*اضغط\s*هنا|اضغط\s*هنا|تحميل|تحميل\s*الملف|غير\s*محدد|غير\s*معروف|بدون\s*عنوان|untitled|document|document\s*\d*|pdf|file|download|click\s*here)$/i;
const isJunkTitle = t => !String(t == null ? '' : t).trim() || JUNK_TITLE.test(String(t).trim());
function titleFromUrl(u) {
  if (!u) return '';
  let s = String(u).split(/[?#]/)[0];
  s = s.substring(s.lastIndexOf('/') + 1);
  try { s = decodeURIComponent(s); } catch (e) {}
  s = s.replace(/\.(pdf|txt|docx?|zip|rar)$/i, '').replace(/[_+]+/g, ' ').trim();
  if (!s || s.length < 3 || /^[\d\s._-]+$/.test(s) || isJunkTitle(s)) return '';
  return s;
}
const fixTitle = o => {
  if (isJunkTitle(o.title)) {
    const alt = titleFromUrl(o.pdfLo) || titleFromUrl(o.pdfHi) || titleFromUrl(o.handle);
    if (alt) o.title = alt;
  }
  return o;
};

const toObj = a => { const o = {}; FIELDS.forEach((f, i) => { o[f] = a[i] === undefined ? '' : a[i]; }); return fixTitle(o); };

let idmap = null;

// فهرس المعرّفات (idmap) بيخزّن «شظية:فهرس»، والفهرس ده بيبقى قديم بعد أي إعادة بناء للشظايا،
// فالصفحة كانت بتعرض سجل تاني خالص (مثال حقيقي: gov-eae1c17b6e2c طلّع سجل Damascus).
// قبل عرض أي سجل بنتأكد إن معرّفه هو المطلوب، وإلا بندوّر عليه جوّه الشظية نفسها.
async function rowByIdInShard(shard, id) {
  const urls = ['data/books/meta/' + shard + '.json', 'data/books/meta/' + shard + '.json.gz'];
  for (const u of urls) {
    let txt = null;
    try {
      const r = await fetch(u);
      if (!r || !r.ok) continue;
      if (u.slice(-3) === '.gz') {
        if (typeof DecompressionStream === 'undefined' || !r.body) continue;
        txt = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
      } else txt = await r.text();
    } catch (e) { continue; }
    let arr = null;
    try { arr = JSON.parse(txt); } catch (e) { arr = null; }
    if (!Array.isArray(arr)) continue;
    const hit = arr.find(x => Array.isArray(x) && String(x[0]) === String(id));
    if (hit) return hit;
  }
  return null;
}

async function resolveRow(ref, id) {
  const parts = String(ref || '').split(':');
  const shard = parts[0], idx = Number(parts[1]);
  const d = await load('data/books/meta/' + shard + '.json');
  let row = d && d[idx];
  if (row && String(row[0]) !== String(id)) row = await rowByIdInShard(shard, id);
  return row || null;
}

window.__bookById = async id => {
  // فهرس المعرّفات مقسوم على ٢٥٦ شظية بـmd5 — بنجيب شظية السجل بس بدل ملف ٥٫٥ ميجا
  let ref = null;
  const shardUrl = 'data/books/idmap/' + md5hex(id).slice(0, 2) + '.json';
  // محاولتين للشظية الصغيرة قبل الرجوع لملف الفهرس الكامل (١٩ ميجا، بياخد ٧–٣٧ ثانية)
  for (let attempt = 0; attempt < 2 && !ref; attempt++) {
    try {
      const b = await load(shardUrl + (attempt ? '?r=' + Date.now() : ''));
      ref = b && b[id];
    } catch (e) { ref = null; }
  }
  if (!ref) {
    if (!idmap) idmap = await load('data/books/idmap.json');
    ref = idmap && idmap[id];
  }
  if (!ref) return null;
  const row = await resolveRow(ref, id);
  return row ? toObj(row) : null;
};

window.__bookByIdFresh = async id => {
  try {
    const fresh = await load('data/books/idmap.json', Date.now());
    const ref = fresh && fresh[id];
    if (!ref) return null;
    const row = await resolveRow(ref, id);
    return row ? toObj(row) : null;
  } catch (e) { return null; }
};

let latest = null;
window.__booksByProvider = async (provider, exceptId, n) => {
  if (!latest) latest = await load('data/books/manifest.json');
  const picks = [];
  const pool = (latest && latest.latest) || [];
  for (const row of pool) {
    const b = Array.isArray(row) ? toObj(row) : row;
    if (b.id === exceptId) continue;
    if (provider && b.provider !== provider) continue;
    picks.push(b);
    if (picks.length >= n) break;
  }
  return picks;
};


// ===== تنظيف العرض =====
const PUB_PLACEHOLDER = {
  'publisher not identified': 'غير محدد',
  'place of publication not identified': 'غير محدد',
  'date of publication not identified': '',
  's.n.': 'د.ن.', 's.l.': 'د.م.', 'n.p.': 'د.ن.'
};

export function cleanPublisher(v) {
  const t = String(v || '').trim();
  const k = t.toLowerCase().replace(/[.\s]+$/, '');
  if (PUB_PLACEHOLDER[k] !== undefined) return PUB_PLACEHOLDER[k];
  return t.replace(/[\s:=،,.;\-–—/]+$/u, '');
}

export function cleanTitle(v) {
  return String(v || '').replace(/[\s:=،,.;\-–—/]+$/u, '').trim();
}

export function cleanDate(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  const nums = (t.match(/\d{3,4}/g) || []).map(Number).filter(n => n > 500 && n < 2100);
  const uniq = [...new Set(nums)];
  const hijri = uniq.find(n => n < 1500);
  const greg = uniq.find(n => n >= 1500 && n <= 2026);
  if (hijri && greg) return hijri + ' هـ / ' + greg + ' م';
  if (hijri) return hijri + ' هـ';
  if (greg) return greg + ' م';
  return t;
}
