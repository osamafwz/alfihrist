import { norm, variants } from './text.js?v=20261228b4';

// كارت السجل الموحّد: نفس مكوّن كارت صفحة الرسائل (article.card) في كل نتائج البحث وكل الأقسام.
// أي حقل فاضي ما يظهرش: لا سطر فاضي ولا شارة فاضية.
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = v => v !== undefined && v !== null && String(v).trim() !== '';
const first = s => String(s || '').split(';')[0].trim();

// أسماء اللغات: المخزّن في البيانات كود (ar/en) وفي الرسائل الاسم العربي جاهز
// Bundle 3: ISO-normalized language labels (books had 305 raw values:
// ar/Arabic/ara/العربية/arabic were separate filter options).
const LANG = { ar: 'العربية', ara: 'العربية', arabic: 'العربية', 'العربية': 'العربية', 'عربي': 'العربية',
  en: 'الإنجليزية', eng: 'الإنجليزية', english: 'الإنجليزية', fr: 'الفرنسية', fra: 'الفرنسية', fre: 'الفرنسية',
  french: 'الفرنسية', de: 'الألمانية', deu: 'الألمانية', german: 'الألمانية',
  es: 'الإسبانية', spa: 'الإسبانية', spanish: 'الإسبانية', it: 'الإيطالية', ita: 'الإيطالية', italian: 'الإيطالية',
  pt: 'البرتغالية', por: 'البرتغالية', nl: 'الهولندية', tr: 'التركية', tur: 'التركية', turkish: 'التركية',
  fa: 'الفارسية', fas: 'الفارسية', per: 'الفارسية', persian: 'الفارسية', farsi: 'الفارسية',
  ur: 'الأردية', urd: 'الأردية', urdu: 'الأردية', ru: 'الروسية', rus: 'الروسية', russian: 'الروسية',
  la: 'اللاتينية', lat: 'اللاتينية', latin: 'اللاتينية', ota: 'العثمانية', ottoman: 'العثمانية',
  el: 'اليونانية', gre: 'اليونانية', greek: 'اليونانية', he: 'العبرية', heb: 'العبرية', hebrew: 'العبرية',
  und: '', other: 'أخرى', zxx: '' };
export const langLabel = v => {
  const s = String(v || '').trim();
  if (!s) return '';
  return LANG[s.toLowerCase()] !== undefined ? LANG[s.toLowerCase()] : (/^[A-Za-z]{2,3}$/.test(s) ? '' : s);
};

// تنضيف أسماء المؤلفين: الميتاداتا بتحط لاحقة زي «, author.» أو «(author)» أو «, aut.» بعد الاسم
const cleanAuthor = v => String(v == null ? '' : v)
  .replace(/\(\s*authors?\s*\.?\s*\)/gi, ' ')
  .replace(/[,;]?\s*\bauthors?\b\.?/gi, ' ')
  .replace(/[,;]?\s*\baut\b\.?/gi, ' ')
  .replace(/\s*[,;]\s*(?=[,;]|$)/g, '')
  .replace(/\s+([,;])/g, '$1')
  .replace(/\s{2,}/g, ' ')
  .replace(/^[\s,;.]+|[\s,;.]+$/g, '')
  .trim();


// عنوان إنجليزي خالص ياخد lang="en" عشان قارئ الشاشة ينطقه صح (حزمة ٤)
const titleLang = t => {
  const s = String(t || '');
  const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return (!ar && lat >= 3) ? ' lang="en"' : '';
};

// o: { href, title, titleHtml?, badges:[[نص, صنف]], meta:[{t, a?, html?}], source, btn, extra?, after? }
export function recordCard(o) {
  const badges = (o.badges || []).filter(b => has(b[0]))
    .map(b => '<span class="b ' + (b[1] || '') + '">' + esc(b[0]) + '</span>').join('');
  const meta = (o.meta || []).filter(m => m && (has(m.t) || has(m.html)))
    .map(m => '<span' + (m.a ? ' class="a"' : '') + ' dir="auto">'
      + (has(m.html) ? m.html : '<bdi>' + esc(m.a ? cleanAuthor(m.t) : m.t) + '</bdi>') + '</span>').join('');
  const title = has(o.titleHtml) ? o.titleHtml : '<bdi>' + esc(o.title) + '</bdi>';
  const src = has(o.source) ? '<span class="cs">المصدر: <b dir="auto"><bdi>' + esc(o.source) + '</bdi></b></span>' : '<span class="cs"></span>';
  return '<article class="card"><div class="ctop"><h4 class="ct"><a href="' + esc(o.href) + '" dir="auto"' + titleLang(o.title) + '>' + title + '</a></h4>'
    + (badges ? '<div class="badges">' + badges + '</div>' : '') + '</div>'
    + (meta ? '<div class="cm">' + meta + '</div>' : '')
    + (o.note || '')
    + '<div class="cf">' + src + '<div class="ca">' + (o.extra || '')
    + '<a class="mb dl" href="' + esc(o.href) + '">' + (o.btn || 'افتح السجل') + '</a></div></div>'
    + (o.after || '') + '</article>';
}

// رسالة جامعية: rec = [عنوان، باحث، قسم، سنة، درجة، لغة، جامعة، رابط، تخصص دقيق، موضوع، لغة بالعربي]
export function thesisCard(rec, titleHtml, note) {
  return recordCard({
    href: rec[7], title: rec[0], titleHtml,
    badges: [['رسالة جامعية', 'b-type'], [rec[9], 'b-topic'], [rec[4], 'b-deg'], [rec[10], 'b-lang']],
    meta: [{ t: rec[1], a: 1 }, { t: rec[6] }, { t: rec[3] }, { t: rec[2] }],
    source: rec[6], note: note
  });
}

// كتاب/مخطوطة: a = [id,title,author,publisher,place,date,language,pages,subject,handle,pdfLo,pdfHi,provider]
export function bookCard(a, extra) {
  const o = extra || {};
  return recordCard({
    href: 'book.html?id=' + encodeURIComponent(a[0]), title: a[1], titleHtml: o.titleHtml,
    badges: [['كتاب', 'b-type'], [first(a[8]), 'b-topic'], [o.year || '', 'b-year'], [langLabel(a[6]), 'b-lang']],
    meta: [{ t: a[2], a: 1 }, { t: a[3] }, { t: a[4] }, { t: a[5] }, o.copies ? { t: o.copies } : {}],
    source: a[12] || a[3], extra: o.btns, after: o.after, note: o.note
  });
}

// مقالة: a = [doi,title,authors,journal,issn,volume,issue,pages,year,lang,pdf,landing,...]
export function articleCard(a, extra) {
  const o = extra || {};
  const vi = [a[5] ? 'مجلد ' + a[5] : '', a[6] ? 'عدد ' + a[6] : '', a[7] ? 'ص ' + a[7] : '']
    .filter(Boolean).join(' · ');
  return recordCard({
    href: 'article.html?doi=' + encodeURIComponent(a[0]), title: a[1], titleHtml: o.titleHtml,
    badges: [['مقالة علمية', 'b-type'], [a[3], 'b-topic'], [langLabel(a[9]), 'b-lang']],
    meta: [{ t: a[2], a: 1 }, { t: vi }, { t: a[8] }, o.cites ? { t: o.cites } : {}],
    source: a[3], extra: o.btns, note: o.note
  });
}

// براءة اختراع: a = [id,title,inventors,assignee,pubdate,priority,filing,language,abstract,ipc,url,pdf,source,country,...]
export function patentCard(a, extra) {
  const o = extra || {};
  return recordCard({
    href: 'patent.html?id=' + encodeURIComponent(a[0]), title: a[1], titleHtml: o.titleHtml,
    badges: [['براءة اختراع', 'b-type'], [first(a[9]), 'b-topic'], [langLabel(a[7]), 'b-lang']],
    meta: [{ t: a[2], a: 1 }, { t: a[3] }, { t: a[4] ? 'نشر ' + a[4] : '' },
      { t: a[6] ? 'إيداع ' + a[6] : '' }, { t: a[13] }],
    source: a[12] || a[3], extra: o.btns, note: o.note
  });
}

// مجلة: صف واحد في صفحة المجلات (اسم + عدد المقالات)
export function magCard(o) {
  return recordCard({
    href: o.href, title: o.name, badges: [[o.kind || 'مجلة', 'b-type']],
    meta: [{ t: Number(o.count || 0).toLocaleString('en-US') + ' مقالة' }], source: '', btn: 'عرض المقالات'
  });
}

// مقتطف من الملخص لما الكلمة تكون جوه السجل ومش ظاهرة في الكارت — سطر واحد، والكلمة مظللة
export function abstractNote(text, toks, width) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const n = width || 34;
  let at = -1;
  for (let i = 0; i < words.length && at < 0; i++) {
    const w = norm(words[i]);
    if (toks.some(t => { const tt = norm(t); return w === tt || w.indexOf(tt) === 0 || variants(tt).some(v => w.indexOf(norm(v)) === 0); })) at = i;
  }
  if (at < 0) at = 0;
  const from = Math.max(0, at - 8), to = Math.min(words.length, from + n);
  let out = words.slice(from, to).join(' ');
  if (from > 0) out = '… ' + out;
  if (to < words.length) out += ' …';
  const html = out.split(/([^\p{L}\p{N}]+)/u).map(p => {
    const pn = norm(p);
    if (!pn) return esc(p);
    const hit = toks.some(t => { const tt = norm(t); return pn === tt || variants(tt).includes(pn) || variants(pn).includes(tt) || pn.indexOf(tt) === 0; });
    return hit ? '<mark>' + esc(p) + '</mark>' : esc(p);
  }).join('');
  return '<p class="cab">' + html + '</p>';
}

// تظليل كلمات البحث: الكلمة بلونها الطبيعي وخلفية صفراء (نفس أصفر الموقع)
export function highlight(text, toks) {
  const src = String(text == null ? '' : text);
  if (!toks || !toks.length) return '<bdi>' + esc(src) + '</bdi>';
  const html = src.split(/([^\p{L}\p{N}]+)/u).map(part => {
    const pn = norm(part);
    if (!pn) return esc(part);
    const hit = toks.some(t => {
      const tt = norm(t);
      if (!tt) return false;
      return pn === tt || pn.indexOf(tt) === 0 || variants(tt).includes(pn) || variants(pn).includes(tt);
    });
    return hit ? '<mark>' + esc(part) + '</mark>' : esc(part);
  }).join('');
  return '<bdi>' + html + '</bdi>';
}
