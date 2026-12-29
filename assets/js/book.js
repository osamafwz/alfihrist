// صفحة تفاصيل كتاب واحد: book.html?id=...
import { esc, nf, cleanTitle, cleanPublisher, cleanDate, fileLabel } from './bookdata.js?v=9c589e3f8a';
import { md5hex } from './md5.js';
import { setJsonLd, peopleList, langCode } from './jsonld.js';
import { srcChip } from './srcbox.js';

const $ = id => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id') || '';

function row(label, value) {
  if (!value) return '';
  return '<div class="bk-row"><dt>' + label + '</dt><dd><bdi>' + esc(value) + '</bdi></dd></div>';
}

async function main() {
  const r0 = document.getElementById('rows');
  if (r0 && !r0.children.length) r0.innerHTML = '<div class="bk-row"><dt>الحالة</dt><dd>جارٍ تحميل بيانات الكتاب…</dd></div>';
  if (!id) { $('title').textContent = 'لم يُحدَّد كتاب'; return; }
  // عنوان عربي فوري من ميتاداتا السجل الواحد: idmap (ملف صغير) ثم شظية meta (~٢٥٠ كيلو).
  // مش بنستنى فهرس ١٩ ميجا، وبنكتب بس لو العنوان لسه «…» — ومفيش أي نص لاتيني.
  (async function quickTitle() {
    try {
      const h = md5hex(id).slice(0, 2);
      const mr = await fetch('data/books/idmap/' + h + '.json');
      if (!mr.ok) return;
      const map = await mr.json();
      const ref = map && map[id];
      if (!ref) return;
      const shard = String(ref).split(':')[0];
      const sr = await fetch('data/books/meta/' + shard + '.json');
      if (!sr.ok) return;
      const arr = await sr.json();
      if (!Array.isArray(arr)) return;
      const row = arr.find(x => Array.isArray(x) && String(x[0]) === String(id));
      const t = row && row[1] ? cleanTitle(row[1]) : '';
      if (!t) return;
      const el = $('title');
      if (el && (el.textContent || '').trim() === '…') {
        el.innerHTML = '<bdi>' + esc(t) + '</bdi>';
        document.title = t + ' — تحميل PDF · الفهرست';
        const cr = $('crumb'); if (cr) cr.textContent = t.slice(0, 40);
      }
    } catch (e) { /* نسيب «…» زي ما هي */ }
  })();
  // سقف زمني للبحث: الفهرس الكامل ١٩ ميجا، ولو التحميل علّق كانت الصفحة تفضل على «…» للأبد.
  const withLimit = (pr, ms) => Promise.race([pr, new Promise(r => setTimeout(() => r('__timeout__'), ms))]);
  // الفهرس الكامل ١٩ ميجا: بدل ما نطلع «تعذّر» بعد ٩ ثواني والسجل يوصل بعدها،
  // بنقول «بيحمّل» ونستنى لحد ٤٥ ثانية.
  const slowT = setTimeout(function () {
    var rr = document.getElementById('rows');
    if (rr && !rr.querySelector('.bk-ready')) rr.innerHTML = '<div class="bk-row"><dt>الحالة</dt><dd>بيحمّل بيانات الكتاب… الفهرس الكبير بياخد وقت في أول زيارة.</dd></div>';
  }, 6000);
  let book = await withLimit(Promise.resolve(window.__bookById(id)), 45000);
  clearTimeout(slowT);
  // لو السجل مش موجود في النسخة المكاشة، جرّب نسخة جديدة من الفهارس قبل ما نقول «غير موجود»
  if (!book && window.__bookByIdFresh) { try { book = await withLimit(Promise.resolve(window.__bookByIdFresh(id)), 20000); } catch (e) {} }
  if (book === '__timeout__') {
    $('title').textContent = 'تعذّر تحميل السجل';
    $('who').textContent = '';
    $('rows').innerHTML = '<div class="bk-row"><dt>ملاحظة</dt><dd>التحميل أخد وقت أطول من المتوقع (غالبًا أثناء تحديث الموقع). '
      + '<a href="" onclick="location.reload();return false;">إعادة المحاولة</a></dd></div>';
    return;
  }
  if (!book) {
    $('title').textContent = 'الكتاب غير موجود';
    $('who').textContent = '';
    $('rows').innerHTML = '<div class="bk-row"><dt>ملاحظة</dt><dd>لا يوجد سجل بهذا المعرّف. عُد إلى صفحة الكتب وافتح الكتاب من نتائج البحث.</dd></div>';
    return;
  }
  document.title = cleanTitle(book.title) + (book.author ? ' — ' + book.author : '') + ' — تحميل PDF · الفهرست';
  var md=document.querySelector('meta[name="description"]'); if(md) md.setAttribute('content','تحميل كتاب «'+cleanTitle(book.title)+'»'+(book.author?' لـ'+book.author:'')+' PDF من مصدره عبر الفهرست، بدون تسجيل.');
  var cl=document.querySelector('link[rel="canonical"]'); if(!cl){cl=document.createElement('link');cl.rel='canonical';document.head.appendChild(cl);} cl.href='https://osamafwz.github.io/alfihrist/book.html?id='+encodeURIComponent(book.id);
  $('crumb').textContent = book.title.slice(0, 40);
  $('title').innerHTML = '<bdi>' + esc(cleanTitle(book.title)) + '</bdi>';
  $('who').innerHTML = book.author ? '<bdi>' + esc(book.author) + '</bdi>' : '';
  if (window.FHREC) window.FHREC.badges(document.getElementById('badges'), [
    { t: 'topic', v: book.subject },
    { t: 'year', v: (String(cleanDate(book.date)).match(/(1[0-9]{3}|20[0-9]{2})/) || [])[1] },
    { t: 'lang', v: book.language }
  ]);
  var rid = document.getElementById('rid'); if (rid) rid.textContent = String(book.id || '');
  $('rows').innerHTML = [
    row('المؤلف', book.author),
    row('الناشر', cleanPublisher(book.publisher)),
    row('مكان النشر', cleanPublisher(book.place)),
    row('تاريخ النشر', cleanDate(book.date)),
    row('اللغة', book.language),
    row('الموضوع', book.subject),
    row('عدد الصفحات', book.pages)
  ].join('');

  const btns = [];
  const canon = 'https://osamafwz.github.io/alfihrist/book.html?id=' + encodeURIComponent(book.id);
  const ld = { '@context': 'https://schema.org', '@type': 'Book', name: cleanTitle(book.title), url: canon, identifier: String(book.id || '') };
  const au = peopleList(book.author); if (au) ld.author = au;
  const pub = cleanPublisher(book.publisher); if (pub) ld.publisher = { '@type': 'Organization', name: pub };
  const dpRaw = cleanDate(book.date);
  const dpYear = (String(dpRaw).match(/(1[0-9]{3}|20[0-9]{2})/) || [])[1];
  if (dpYear) ld.datePublished = dpYear;
  const lg = langCode(book.language); if (lg) ld.inLanguage = lg;
  const pg = parseInt(String(book.pages || '').replace(/[^\d]/g, ''), 10); if (Number.isFinite(pg) && pg > 0) ld.numberOfPages = pg;
  if (book.subject) ld.about = String(book.subject);
  if (book.handle) ld.sameAs = String(book.handle);
  setJsonLd(ld);
  // مصادر النص: أي مصدر جديد يتضاف بسطر واحد هنا (البادئة → اسم المصدر اللي بيتسلم للـWorker).
  const TEXT_SOURCES = { shamela: 'shamela', badia: 'badia', turath: 'turath' };
  const idStr = String(book.id || '');
  const pre = (idStr.match(/^([a-z]+)-/) || [])[1] || '';
  const textSrc = String(book.source || book.text_source || '').toLowerCase() || (TEXT_SOURCES[pre] ? pre : '');
  const isShamela = !!textSrc && !!TEXT_SOURCES[textSrc];
  if (isShamela) {
    const sid = idStr.slice(textSrc.length + 1);
    btns.push((window.FHDL||function(h,l){return '<a class="btn bp" href="'+h+'">'+(l||'حمّل PDF')+'</a>';})('print.html?id=' + encodeURIComponent(sid) + '&src=' + encodeURIComponent(textSrc), 'حمّل PDF', { newTab: false }));
  } else if (book.pdfLo) {
    btns.push((window.FHDL||function(h,l){return '<a class="btn bp" href="'+h+'">'+(l||'حمّل PDF')+'</a>';})(esc(book.pdfLo), /صورة|صور|jpg|jpeg|png|tif/i.test(String(book.pdfLo)) ? 'حمّل الصور' : 'حمّل PDF'));
  }


  if (book.handle && !isShamela) btns.push('<a class="ab-badge mint" href="' + esc(book.handle) + '" target="_blank" rel="noopener">صفحة الكتاب في المكتبة</a>');
  $('dl').innerHTML = btns.join('') + srcChip(book.provider);

  // نسخ أخرى متاحة: نفس الكتاب عند مصادر تانية (من بيانات الدمج) — تحت زر التحميل مباشرة
  const copies = (book.copies || []).filter(c => c && c.url);
  if (copies.length) {
    const box = document.createElement('div');
    box.className = 'rec-src';
    box.style.marginTop = '10px';
    box.innerHTML = '<b>نسخ أخرى متاحة:</b> ' + copies.map(function (c) {
      const label = c.title || c.src || 'نسخة';
      return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(label) + '</a>'
        + (c.src ? ' <span style="opacity:.7">(' + esc(c.src) + ')</span>' : '');
    }).join(' · ');
    const dl = $('dl');
    if (dl) dl.insertAdjacentElement('afterend', box);
  }

  const mk = document.getElementById('mkpdf');
  if (mk && isShamela) mk.hidden = true;
  if (mk) mk.addEventListener('click', async () => {
    const { downloadRecordPdf } = await import('./pdfimg.js?v=9c589e3f8a');
    await downloadRecordPdf(book, '');
  });

  // كتب تانية من نفس المكتبة
  const more = await window.__booksByProvider(book.provider, book.id, 6);
  $('more').innerHTML = more.map(b =>
    '<article class="art-card"><h3><a href="book.html?id=' + encodeURIComponent(b.id) + '"><bdi>' + esc(b.title) + '</bdi></a></h3>'
    + '<p class="ab-auth"><bdi>' + esc(b.author || '') + '</bdi></p>'
    + '<p class="ab-meta"><bdi>' + esc([b.publisher, b.date].filter(Boolean).join(' · ')) + '</bdi></p></article>').join('')
    || '<p class="bk-note">لا توجد كتب أخرى من المكتبة نفسها في الفهرست.</p>';
}

main();
