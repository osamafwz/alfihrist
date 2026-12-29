// Single article page: article.html?doi=...
import { byDoi, abstractOf, manifest } from './artdata.js';
import { setJsonLd, peopleList, langCode } from './jsonld.js';
import { srcChip, pdfSourceLabel } from './srcbox.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

function setMeta(title, desc) {
  document.title = title;
  const put = (sel, attr, val) => {
    let el = document.querySelector(sel);
    if (!el) { el = document.createElement('meta'); el.setAttribute(attr.split('=')[0], attr.split('=')[1].replace(/"/g, '')); document.head.appendChild(el); }
    el.setAttribute('content', val);
  };
  const og = (prop, val) => {
    let el = document.querySelector('meta[property="' + prop + '"]');
    if (!el) { el = document.createElement('meta'); el.setAttribute('property', prop); document.head.appendChild(el); }
    el.setAttribute('content', val);
  };
  const md = document.querySelector('meta[name="description"]');
  if (md) md.setAttribute('content', desc);
  og('og:title', title); og('og:description', desc); og('og:type', 'article');
}

const saneVal = (k, v) => {
  const s = String(v == null ? '' : v).trim();
  if (!s) return false;
  if (/^0\s*[-–]\s*0$/.test(s)) return false;          // صفحات 0-0
  if (/^0+$/.test(s)) return false;                      // أصفار
  if (k === 'السنة' || k === 'سنة النشر') {
    const y = parseInt(s, 10);
    if (!Number.isFinite(y) || y < 1000 || y > 2026) return false;  // سنة مستقبلية أو غير منطقية
  }
  return true;
};

function facts(a) {
  const rows = [
    ['المجلة', a.journal], ['ISSN', a.issn], ['المجلد', a.volume], ['العدد', a.issue],
    ['الصفحات', a.pages], ['السنة', a.year], ['النوع', a.type], ['الاستشهادات', a.citations], [/^asjp-/.test(String(a.doi)) ? 'معرّف ASJP' : (/^(?:(?:imamu|uot)-|h:)/.test(String(a.doi)) ? 'المعرّف' : 'DOI'), a.doi]
  ].filter(r => saneVal(r[0], r[1]));
  return rows.map(([k, v]) => {
    if (k === 'DOI' || k === 'المعرّف') {
      const noDoi = /^(?:(?:asjp|imamu|uot)-|h:)/.test(String(a.doi));
      const href = a.landing || (noDoi ? '' : 'https://doi.org/' + a.doi);
      if (!href) return '<dt>' + k + '</dt><dd dir="ltr" style="display:inline-block">' + esc(v) + '</dd>';
      return '<dt>' + k + '</dt><dd><a href="' + esc(href) + '" target="_blank" rel="noopener" style="direction:ltr;display:inline-block">' + esc(v) + '</a></dd>';
    }
    return '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>';
  }).join('');
}

async function init() {
  const doi = (new URLSearchParams(location.search).get('doi') || '').trim();
  if (!doi) { $('title').textContent = 'لم تُحدَّد مقالة'; return; }
  const a = await byDoi(doi);
  if (!a) {
    try {
      const r = await fetch('data/art/ojs-verification.json');
      if (r.ok) {
        const index = (await r.json()).aliases || {};
        const replacement = Object.prototype.hasOwnProperty.call(index, doi) ? index[doi] : '';
        if (replacement && replacement !== doi) { location.replace('article.html?doi=' + encodeURIComponent(replacement)); return; }
      }
    } catch (_) {}
    $('title').textContent = 'المقالة غير موجودة';
    $('auth').textContent = 'الـDOI: ' + doi;
    return;
  }
  const head = a.title + (a.authors ? ' — ' + a.authors : '') + (a.pdf ? ' — تحميل PDF' : '') + ' | الفهرست';
  if (window.FHREC) window.FHREC.badges(document.getElementById('badges'), [
    { t: 'topic', v: a.topic || a.journal }, { t: 'year', v: a.year }, { t: 'lang', v: a.language }
  ]);
  var rid = document.getElementById('rid'); if (rid) rid.textContent = String(a.doi || doi || '');
  var srcEl = document.getElementById('src'); if (srcEl && a.journal) srcEl.innerHTML = 'مصدر الملف: <b>' + String(a.journal).replace(/[&<>]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]; }) + '</b>';
  setMeta(head, ('تحميل مقالة «' + a.title + '»' + (a.authors ? ' لـ' + a.authors : '') + (a.pdf ? ' PDF' : '') + ' من مصدرها عبر الفهرست' + (a.journal ? ' — ' + a.journal : '') + (a.year ? ' ' + a.year : '') + '.'));
  const canon = 'https://osamafwz.github.io/alfihrist/article.html?doi=' + encodeURIComponent(a.doi);
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', canon);
  const ld = {
    '@context': 'https://schema.org', '@type': 'ScholarlyArticle',
    name: a.title, headline: a.title, url: canon,
    identifier: { '@type': 'PropertyValue', propertyID: /^10\./.test(a.doi) ? 'DOI' : 'identifier', value: a.doi }
  };
  const au = peopleList(a.authors); if (au) ld.author = au;
  const lg = langCode(a.lang); if (lg) ld.inLanguage = lg;
  if (a.year) ld.datePublished = String(a.year);
  if (a.pages) ld.pagination = String(a.pages);
  if (a.journal) {
    const per = { '@type': 'Periodical', name: a.journal };
    if (a.issn) per.issn = String(a.issn);
    let part = per;
    if (a.volume) part = { '@type': 'PublicationVolume', volumeNumber: String(a.volume), isPartOf: per };
    if (a.issue) part = { '@type': 'PublicationIssue', issueNumber: String(a.issue), isPartOf: part };
    ld.isPartOf = part;
  }
  if (a.landing || a.doi) ld.sameAs = a.landing || ('https://doi.org/' + a.doi);
  if (a.pdf) ld.encoding = { '@type': 'MediaObject', contentUrl: a.pdf, encodingFormat: 'application/pdf' };
  setJsonLd(ld);
  $('title').textContent = a.title;
  $('auth').innerHTML = '<bdi>' + esc(a.authors || '') + '</bdi>';
  $('crumb').textContent = a.journal || 'مقالة';
  const pdf = $('pdf'), land = $('land');
  if (a.pdf) { pdf.href = a.pdf; pdf.insertAdjacentHTML('afterend', srcChip(pdfSourceLabel(a.pdf))); }
  else { pdf.remove(); }
  land.href = a.landing || ('https://doi.org/' + a.doi);
  $('facts').innerHTML = facts(a);
  const ab = await abstractOf(a.doi);
  const isIeee = String(a.doi || '').toLowerCase().startsWith('10.1109/');
  if (ab) {
    $('abs').textContent = ab;
  } else {
    const pub = a.landing || ('https://doi.org/' + (a.doi || ''));
    $('abs').innerHTML = (isIeee
      ? '<span class="abs-src">الملخص عند المصدر.</span>'
      : '')
      + ' <a class="ab-pdf alt" style="display:inline-flex;margin-top:12px" href="' + esc(pub) + '" target="_blank" rel="noopener">'
      + (isIeee ? 'افتح الورقة عند الناشر' : 'افتح الصفحة عند الناشر') + '</a>';
  }
  const same = $('same');
  if (same) {
    const mf = await manifest();
    same.innerHTML = mf
      ? '<p class="ab-meta">إجمالي المقالات المفهرسة: ' + mf.count.toLocaleString('en-US') + ' في ' + mf.journalCount.toLocaleString('en-US') + ' مجلة. <a href="articles.html?journal=' + encodeURIComponent(a.journal || '') + '">كل مقالات ' + esc(a.journal || 'المجلة') + '</a></p>'
      : '';
  }
}
init();
