// أرقام الهيرو والهيدر والفوتر تُحدَّث من مانيفستات العائلات وقت التحميل.
// القيمة المكتوبة في HTML (وقت البناء) تفضل كاحتياطي لو الجافاسكريبت مقفول.
import { loadJSON } from './gz.js';

const SRC = {
  theses: 'data/stats.json',
  books: 'data/books/manifest.json',
  articles: 'data/art/manifest.json',
  patents: 'data/patents/manifest.json',
  magazines: 'data/art/journals.json',
};

const num = n => Number(n || 0).toLocaleString('en-US');

function pick(kind, d) {
  if (!d) return 0;
  if (kind === 'magazines') return Array.isArray(d) ? d.length : 0;
  if (kind === 'books') return Number(d.count || d.groups || 0);
  if (kind === 'patents') return Number(d.count || 0);
  if (kind === 'articles') return Number(d.count || 0);
  if (kind === 'theses') return Number(d.total || 0);
  return 0;
}

(async function () {
  const counts = {};
  // المصدر الواحد للأرقام: data/stats.json. المانيفستات بقت احتياطي لو الملف مش موجود
  // أو ناقص حقل — عشان ما يظهرش رقمين متعارضين على نفس الصفحة.
  let stats = null;
  try { stats = await loadJSON('data/stats.json'); } catch (e) { stats = null; }
  await Promise.all(Object.entries(SRC).map(async ([k, url]) => {
    try { counts[k] = pick(k, await loadJSON(url)); } catch { counts[k] = 0; }
  }));
  if (stats) {
    if (stats.total) counts.theses = Number(stats.total) || counts.theses;
    if (stats.universities) counts.universities = Number(stats.universities);
    if (stats.topics) counts.topics = Number(stats.topics);
  }

  const hero = { 'books.html': 'books', 'theses.html': 'theses', 'articles.html': 'articles',
                 'magazines.html': 'magazines', 'patents.html': 'patents' };
  document.querySelectorAll('.hero-stats .hstat').forEach(a => {
    const href = (a.getAttribute('href') || '').split('?')[0];
    const k = hero[href];
    if (!k || !counts[k]) return;
    const el = a.querySelector('span');
    if (el) el.textContent = num(counts[k]);
  });

  // الإجمالي = رسائل + كتب + مقالات + براءات. المجلات وعاء والمقال جواه،
  // فلو دخلت في الجمع بتتحسب مرتين — وليها سطر لوحدها.
  const TOTAL_KEYS = ['theses', 'books', 'articles', 'patents'];
  // لو stats.json فيه الإجمالي الجاهز بنستخدمه، وإلا بنجمعه من العائلات (بدون المجلات)
  const total = (stats && Number(stats.grand_total)) || TOTAL_KEYS.reduce((s, k) => s + (counts[k] || 0), 0);
  if (!total) return;

  // أي عنصر معلّم بـ data-stats="<حقل>" بيتكتب من نفس الملف
  document.querySelectorAll('[data-stats]').forEach(el => {
    const k = el.getAttribute('data-stats');
    const v = k === 'total' ? total : counts[k];
    if (v) el.textContent = num(v);
  });

  const nav = document.querySelector('.nav-count');
  if (nav) nav.textContent = num(total) + ' سجل';

  document.querySelectorAll('.footer-bottom, .footer-inner').forEach(scope => {
    scope.querySelectorAll('p, span').forEach(el => {
      if (/[\d,]+\s*سجل في\s*\d+\s*عائلات/.test(el.textContent)) {
        el.textContent = el.textContent.replace(/[\d,]+\s*سجل في\s*(\d+)\s*عائلات/, num(total) + ' سجل في $1 عائلات');
      }
    });
  });
})();
