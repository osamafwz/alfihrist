// الرئيسية بتصميم الفهرست الجديد (DeepSeek) — كل رقم هنا من البيانات الحقيقية وقت البناء.
import fs from 'node:fs';
import path from 'node:path';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('en-US');
const trim = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/[\s،,.:;·-]+$/, '') + '…'; };
const readJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };
const goodYear = y => { const s = String(y || '').trim(); return /^(1[89]\d\d|20\d\d)$/.test(s) ? s : ''; };

const MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg>';
const ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICON_ARROW = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

export function renderHome(ctx) {
  const { ROOT, BASE, SLOGAN, BUILD_DATE } = ctx;
  const SHARE_HTML = fs.readFileSync(path.join(ROOT, 'build/partials/share.html'), 'utf8').trim();
  const thesesCount = ctx.thesesCount;
  const latestTheses = ctx.latestTheses || [];

  const booksMf = readJSON(path.join(ROOT, 'data/books/manifest.json'), {});
  const artMf = readJSON(path.join(ROOT, 'data/art/manifest.json'), {});
  const patMf = readJSON(path.join(ROOT, 'data/patents/manifest.json'), {});
  const journals = readJSON(path.join(ROOT, 'data/art/journals.json'), []);
  const stats = readJSON(path.join(ROOT, 'data/stats.json'), {});
  const isced = readJSON(path.join(ROOT, 'data/isced.json'), null);
  const ledger = readJSON(path.join(ROOT, 'data/added-ledger.json'), {});
  const nav = readJSON(path.join(ROOT, 'build/partials/nav.json'), []);

  // مصدر واحد للأرقام: data/stats.json (يكتبه البناء)، والمانيفستات احتياطي فقط
  const booksCount = Number(stats.books || booksMf.count || 0);
  const artCount = Number(stats.articles || artMf.count || 0);
  const patCount = Number(stats.patents || patMf.count || 0);
  const magCount = Number(stats.magazines || (Array.isArray(journals) ? journals.length : 0));
  const total = Number(stats.grand_total || (thesesCount + artCount + booksCount + patCount)); // المجلات مش سجلات
  const unisCount = Number(stats.universities || 0);
  const addedToday = Object.values(ledger).filter(d => d === BUILD_DATE).length;

  const ASSET_V = ctx.ASSET_V || '1';
  const OG = ctx.OG_IMAGE || 'assets/og-cover-3a855ba3.png';

  const FAM = [
    { id: 'theses', name: 'الرسائل العلمية', count: thesesCount, href: 'theses.html', sub: unisCount ? `من ${num(unisCount)} جامعة` : 'مستودعات جامعية', cls: 'f-theses',
      ic: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6"/>' },
    { id: 'articles', name: 'المقالات العلمية', count: artCount, href: 'articles.html', sub: `${num(Number(artMf.journalCount || 0))} دورية`, cls: 'f-articles',
      ic: '<path d="M6 3h12v18l-6-3-6 3z"/><path d="M9 8h6M9 12h6"/>' },
    { id: 'books', name: 'الكتب والمخطوطات', count: booksCount, href: 'books.html', sub: `${num(Number(booksMf.withPdf || 0))} بملف مباشر`, cls: 'f-books',
      ic: '<path d="M4 4h7v16H4zM13 4h7v16h-7z"/>' },
    { id: 'magazines', name: 'المجلات العلمية', count: magCount, href: 'magazines.html', sub: 'أعداد ودوريات كاملة', cls: 'f-mags',
      ic: '<path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h5"/>' },
    { id: 'patents', name: 'براءات الاختراع', count: patCount, href: 'patents.html', sub: `${num(Number(patMf.withCount || patCount || 0))} براءة`, cls: 'f-patents',
      ic: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>' },
  ];

  const iscedBroad = (isced && isced.taxonomy && isced.taxonomy.broad) || {};
  const iscedCount = b => {
    if (!isced || !isced.counts) return 0;
    let n = 0;
    for (const k of ['theses', 'books', 'articles']) {
      const by = (isced.counts[k] && isced.counts[k].by_code) || {};
      for (const [c, v] of Object.entries(by)) if (c && c.startsWith(b)) n += v;
    }
    return n;
  };
  const broadCodes = Object.keys(iscedBroad);
  const classified = broadCodes.reduce((a, c) => a + iscedCount(c), 0);
  // نفس مصدر صفحة «غير مصنّف» بالظبط: عدّاد by_code[''] لكل عائلة (مش طرح الإجمالي من المصنّف)
  const uncCount = ['theses', 'books', 'articles'].reduce((a, k) => {
    const by = (isced && isced.counts && isced.counts[k] && isced.counts[k].by_code) || {};
    return a + (by[''] || 0);
  }, 0);

  /* ---------- أحدث الإضافات (من كل عائلة) ---------- */
  const led = id => ledger[id] || '';
  const items = [];
  const addThesis = r => items.push({
    type: 'رسالة جامعية', topic: r.topicLinks && r.topicLinks[0] ? r.topicLinks[0].name : (r.collegeAr || ''),
    title: r.title, url: r.url, author: r.author || '', source: r.university || '', year: goodYear(r.year),
    abstract: r.abstract || '', date: led(r.id), tag: r.degLabel || '',
  });
  const pagesTag = v => {
    const s = String(v == null ? '' : v).trim();
    return /^\d{1,6}$/.test(s) && +s > 0 ? num(s) + ' صفحة' : '';
  };
  const addBook = b => items.push({
    type: 'كتاب', topic: b[7] || '', title: b[1], url: 'book.html?id=' + encodeURIComponent(b[0]),
    author: b[2] || '', source: b[7] || '', year: goodYear(b[3]), abstract: '', date: led(b[0]), tag: pagesTag(b[5]),
  });
  const addArticle = a => items.push({
    type: 'مقالة محكمة', topic: a[3] || '', title: a[1], url: 'article.html?doi=' + encodeURIComponent(a[0]),
    author: a[2] || '', source: a[3] || '', year: goodYear(a[4]), abstract: '', date: led(a[0]), tag: '',
  });
  const addPatent = p => items.push({
    type: 'براءة اختراع', topic: p[3] || '', title: p[1], url: 'patent.html?id=' + encodeURIComponent(p[0]),
    author: p[2] || '', source: p[3] || '', year: goodYear(p[4]), abstract: p[8] || '', date: led(p[0]), tag: '',
  });
  const addJournal = j => items.push({
    type: 'مجلة علمية', topic: 'دورية كاملة', title: j[0], url: 'articles.html?journal=' + encodeURIComponent(j[0]),
    author: '', source: '', year: '', abstract: '', date: led('journal:' + j[0]), tag: num(j[1]) + ' مقالة',
  });

  const HOME_BATCH = 20;
  latestTheses.slice(0, 14).forEach(addThesis);
  (booksMf.latest || []).slice(0, 3).forEach(addBook);
  (artMf.latest || []).slice(0, 3).forEach(addArticle);
  (patMf.latest || []).slice(0, 2).forEach(addPatent);
  if (journals.length) addJournal(journals[0]);
  latestTheses.slice(14, 40).forEach(addThesis);
  (booksMf.latest || []).slice(3, 16).forEach(addBook);
  (artMf.latest || []).slice(3, 16).forEach(addArticle);
  (patMf.latest || []).slice(2, 6).forEach(addPatent);

  const feedCard = it => `    <article class="card">
      <div class="ctop">
        <h4 class="ct"><a href="${esc(it.url)}" dir="auto">${esc(trim(it.title, 190))}</a></h4>
        <div class="badges"><span class="b b-type">${esc(it.type)}</span>${it.topic ? `<span class="b b-topic">${esc(trim(it.topic, 44))}</span>` : ''}${it.date === BUILD_DATE ? '<span class="b b-new">جديد اليوم</span>' : ''}</div>
      </div>
      <div class="cm">${it.author ? `<span class="a">${esc(trim(it.author, 60))}</span>` : ''}${it.source ? `<span>${esc(trim(it.source, 60))}</span>` : ''}${it.year ? `<span>${it.year}</span>` : ''}${it.tag ? `<span>${esc(it.tag)}</span>` : ''}</div>
      ${it.abstract ? `<p class="cab">${esc(trim(it.abstract, 230))}</p>` : ''}
      <div class="cf"><span class="cs">المصدر: <b>${esc(trim(it.source || it.type, 60))}</b></span><div class="ca"><a class="mb dl" href="${esc(it.url)}">افتح السجل</a></div></div>
    </article>`;

  const moreDir = path.join(ROOT, 'data', 'home');
  fs.mkdirSync(moreDir, { recursive: true });
  for (let b = 1; b * HOME_BATCH < items.length; b++) {
    fs.writeFileSync(path.join(moreDir, 'more-' + (b + 1) + '.json'), JSON.stringify(items.slice(b * HOME_BATCH, (b + 1) * HOME_BATCH).map(feedCard)));
  }

  const navLinks = (Array.isArray(nav) ? nav : []).map(([h, l]) =>
    `<a href="${esc(h)}"${h === 'index.html' ? ' class="on"' : ''}>${esc(l)}</a>`).join('');

  const hints = [
    ['اللغة العربية', 'اللغة العربية'], ['الذكاء الاصطناعي', 'الذكاء الاصطناعي'], ['الفقه المقارن', 'الفقه المقارن'],
    ['هندسة البرمجيات', 'هندسة البرمجيات'], ['التنمية المستدامة', 'التنمية المستدامة'],
  ];

  const broadLinks = broadCodes.map(c => `<a class="cc" href="isced/${c}.html"><span class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v14H4zM8 9h8"/></svg></span><span class="cn">${esc(iscedBroad[c])}</span><span class="cn2"><b>${num(iscedCount(c))}</b> سجل</span></a>`).join('\n      ');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="theme-color" content="#F7F3EA">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google-site-verification" content="1swqpMjNG2n2olaf3LB7yR4zHtHNVXCDbIQmTpEt3Ng" />
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta http-equiv="Pragma" content="no-cache">
<meta http-equiv="Expires" content="0">
<title>${esc(SLOGAN)} · فهرس الرسائل الجامعية العربية</title>
<meta name="description" content="${esc(`فهرس ${num(total)} سجلًا في الفهرس: ${num(thesesCount)} رسالة جامعية و${num(artCount)} مقالة علمية و${num(booksCount)} كتابًا و${num(patCount)} براءة اختراع و${num(magCount)} مجلة، مع رابط مباشر لملف كل سجل من مصدره.`)}">
<link rel="canonical" href="${esc(BASE + '/')}">
<link rel="manifest" href="${BASE}/manifest.json">
<link rel="apple-touch-icon" href="${BASE}/assets/pwa/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="الفهرست">
<meta property="og:type" content="website">
<meta property="og:site_name" content="الفهرست">
<meta property="og:title" content="${esc(SLOGAN)}">
<meta property="og:description" content="${esc(`${num(total)} سجلًا في الفهرس.`)}">
<meta property="og:url" content="${esc(BASE + '/')}">
<meta property="og:image" content="${esc(BASE + '/' + OG)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="الفهرست — فهرس الرسائل الجامعية العربية">
<meta name="twitter:image" content="${esc(BASE + '/' + OG)}">
<meta property="og:locale" content="ar_AR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(SLOGAN)}">
<meta name="twitter:description" content="${esc(`${SLOGAN}. ${num(total)} سجلًا في الفهرس.`)}">
<link rel="icon" href="assets/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="assets/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="assets/favicon-16.png">
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
<link rel="preload" as="font" type="font/woff2" href="assets/fonts/plex-ar-400.woff2" crossorigin>
<link rel="preload" as="font" type="font/woff2" href="assets/fonts/kufi-ar.woff2" crossorigin>
<link rel="stylesheet" href="assets/css/theme.css?v=${ASSET_V}">
<link rel="stylesheet" href="assets/css/site.css?v=${ASSET_V}">
<script type="application/ld+json">${ctx.jsonld || ''}</script>
<!-- Cloudflare Web Analytics --><script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "610dcd6d4e8945fea90446efaf796e2f"}'></script><!-- End Cloudflare Web Analytics -->
</head>
<body class="home">

<header class="hdr"><div class="hin">
  <a class="brand" href="index.html"><span class="mark">${MARK}</span><span class="bt"><strong>الفهرست</strong><small>ALFIHRIST</small></span></a>
  <nav class="nav" aria-label="التنقل الرئيسي">${navLinks}</nav>
  <div class="hact"><a class="btn bg bsm" href="isced.html">التخصصات</a><a class="btn bp bsm" href="theses.html">بحث</a></div>
</div></header>

<section class="hero hero-home">
  <div class="hi hi-stack">
    <!-- السلوجان مخفي مؤقتًا بقرار المولى (هيحدد مكانه). للرجوع: اشيل سطر .hero-home .slogan-slot{display:none} من site.css -->
    <div class="slogan-slot">
      <h1>بوابتك الرقمية إلى كنوز المعرفة العربية</h1>
    </div>



    </div>

    <aside class="aside">
      <div class="ah"><h3 data-site="home.hero_title" data-el="home.hero-title" data-el-name="عنوان الكتلة الخضراء">مكتبة الفهرست بالأرقام</h3><span class="live" data-el="home.badge" data-el-name="شارة محدّث"><i></i> محدّث</span></div>
      <div class="sg">
        <div class="sc" data-el="home.stat.theses" data-el-name="بلوك: رسالة جامعية"><div class="n" data-el="home.stat.theses.n" data-el-name="رقم الرسائل" data-data="1">${num(thesesCount)}</div><div class="l" data-el="home.stat.theses.l" data-el-name="ليبل الرسائل">رسالة جامعية</div></div>
        <div class="sc" data-el="home.stat.books" data-el-name="بلوك: كتاب ومخطوطة"><div class="n" data-el="home.stat.books.n" data-el-name="رقم الكتب" data-data="1">${num(booksCount)}</div><div class="l" data-el="home.stat.books.l" data-el-name="ليبل الكتب">كتاب ومخطوطة</div></div>
        <div class="sc" data-el="home.stat.articles" data-el-name="بلوك: مقالة علمية"><div class="n" data-el="home.stat.articles.n" data-el-name="رقم المقالات" data-data="1">${num(artCount)}</div><div class="l" data-el="home.stat.articles.l" data-el-name="ليبل المقالات">مقالة علمية</div></div>
        <div class="sc" data-el="home.stat.mags" data-el-name="بلوك: مجلة علمية"><div class="n" data-el="home.stat.mags.n" data-el-name="رقم المجلات" data-data="1">${num(magCount)}</div><div class="l" data-el="home.stat.mags.l" data-el-name="ليبل المجلات">مجلة علمية</div></div>
        <div class="sc" data-el="home.stat.patents" data-el-name="بلوك: براءة اختراع"><div class="n" data-el="home.stat.patents.n" data-el-name="رقم البراءات" data-data="1">${num(patCount)}</div><div class="l" data-el="home.stat.patents.l" data-el-name="ليبل البراءات">براءة اختراع</div></div>
        <div class="sc sc-total"><div class="n">${num(total)}</div><div class="l">سجل في الفهرس</div></div>
      </div>
      <div class="af"><a href="isced.html" data-el="home.hero-foot-link" data-el-name="لينك تصفح حسب التخصص">تصفح حسب التخصص</a></div>
    </aside>

    <p class="hdesc" data-el="home.search-hint" data-el-name="سطر: ابحث في السجلات" data-data="1">ابحث في ${num(total)} سجل علمي عربي… ووصول مباشر للمصدر</p>

    <form class="search" id="search-form" role="search" method="get">
        <div class="sf">${ICON_SEARCH}<input id="q" name="q" type="search" data-el="home.search-input" data-el-name="خانة البحث" data-site-ph="home.search_placeholder" placeholder="ابحث بعنوان الرسالة أو المؤلف أو الجامعة…" autocomplete="off" spellcheck="false" aria-label="ابحث في الفهرست"></div>
        <button class="sbtn" type="submit" data-el="home.search-button" data-el-name="زرار البحث"><span data-site="home.search_button">ابحث الآن</span> ${ICON_ARROW}</button>
      </form>
  </div>
</section>

<section id="fam-cards" class="famcards" hidden></section>

<div class="wrap" id="search-results-wrap">
  <section class="sec results-section" id="results" hidden>
    <div class="sh"><div><span class="sk" id="res-sub"></span><div class="st" id="res-title"></div></div></div>
    <div class="result-top"><span class="res-count" id="res-count"></span><span class="res-time" id="res-time"></span></div>
    <div class="filters" id="filters"></div>
    <div class="ld-bar" id="loadbar"><i></i></div>
    <div class="cards" id="res-list"></div>
    <div class="more-wrap"><button class="res-more" id="res-more" type="button" style="display:none">المزيد</button></div>
    <nav class="pager" id="res-pager"></nav>
  </section>
</div>

<div class="stats-strip"><div class="stats-in">
  <div class="st-item"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 4 7v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7l-8-4Z"/></svg></span><span><b>بدون تسجيل</b> ولا إعلانات</span></div>
  <div class="st-item"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 19h16"/></svg></span><span><b>تحميل مباشر</b> من المصدر</span></div>
  <div class="st-item"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/></svg></span><span><b>بحث عربي دقيق</b> في العنوان والمؤلف والجهة</span></div>
  <div class="st-item"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg></span><span><b>تصنيف دقيق</b> بالتخصصات</span></div>
  <div class="st-item"><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 18 9 8l4 6 3-4 4 8H4Z"/></svg></span><span><b>${num(addedToday)}</b> سجلًا مضافًا اليوم</span></div>
</div></div>

<main class="wrap">

    <div id="xgroups"></div>

  <section class="sec" id="fam-sec">
    <div class="sh"><div><span class="sk" data-el="home.fam-kicker" data-el-name="سطر فوق عنوان العائلات">خمس عائلات محتوى</span><div class="st" data-el="home.fam-title" data-el-name="عنوان قسم العائلات">تصفح حسب نوع المصدر</div></div>
      <a class="va" href="theses.html">كل السجلات (${num(total)}) ←</a></div>
    <div class="fam-grid">
      ${FAM.map(f => `<a class="fam-card" href="${f.href}">
        <span class="fam-ic">${f.ic ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${f.ic}</svg>` : ''}</span>
        <span class="fam-name">${esc(f.name)}</span>
        <span class="fam-num">${num(f.count)}</span>
        <span class="fam-sub">${esc(f.sub)}</span>
      </a>`).join('\n      ')}
    </div>
  </section>

  <section class="sec" id="isced-sec">
    <div class="sh"><div><span class="sk">التصنيف الأكاديمي ISCED-F 2013</span><div class="st">11 مجالًا عامًا</div></div>
      <a class="va" href="isced.html">جدول التصنيف الكامل ←</a></div>
    <div class="cg">
      ${broadLinks}
      <a class="cc" href="isced/unc.html"><span class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01"/></svg></span><span class="cn">غير مصنّف</span><span class="cn2"><b>${num(uncCount)}</b> سجل</span></a>
    </div>
  </section>

  <section class="sec" id="feed-sec">
    <div class="sh"><div><span class="sk">مضاف حديثًا</span><div class="st">أحدث السجلات</div></div>
      <a class="va" href="theses.html?sort=new">عرض الكل</a></div>
${items.slice(0, HOME_BATCH).map(feedCard).join('\n')}
  <div class="more-wrap" id="homeMoreWrap"><button class="res-more" id="homeMore" type="button" data-next="2">المزيد</button></div>
  <script>
  (function(){
    var b=document.getElementById('homeMore'); if(!b) return;
    b.addEventListener('click', function(){
      var n=b.getAttribute('data-next'); b.disabled=true; b.textContent='جارٍ التحميل…';
      fetch('data/home/more-'+n+'.json').then(function(r){return r.ok?r.json():null;}).then(function(items){
        if(!items||!items.length){ b.textContent='لا مزيد'; b.parentNode.style.display='none'; return; }
        var box=document.getElementById('feed-sec'), wrap=document.getElementById('homeMoreWrap');
        items.forEach(function(h){ var w=document.createElement('div'); w.innerHTML=h; if(w.firstElementChild) box.insertBefore(w.firstElementChild, wrap); });
        if(items.length<20){ b.textContent='لا مزيد'; b.parentNode.style.display='none'; return; }
        b.setAttribute('data-next', String(Number(n)+1)); b.disabled=false; b.textContent='المزيد';
      }).catch(function(){ b.disabled=false; b.textContent='المزيد'; });
    });
  })();
  </script>
  </section>

  <div class="fb">
    <div class="fbi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg></div>
    <div class="fbt">
      <h3 data-site="callout.title">الفهرست لا يستضيف الملفات</h3>
      <p>الملف يُفتح دائماً عند مصدره في المستودع الجامعي. بلا تسجيل، بلا إعلانات، وبلا بيع للبيانات.</p>
    </div>
    <div class="fbs">
      <div class="fb-s"><b>${num(unisCount)}</b><span>جامعة</span></div>
      <div class="fb-s"><b>${num(new Set((ctx.providers || [])).size || 21)}</b><span>مستودعًا</span></div>
      <div class="fb-s"><b>11</b><span>مجالًا</span></div>
    </div>
  </div>

</main>

<footer class="ft"><div class="fti">
  <div class="ftop">
    <div class="fbrand">
      <a class="brand" href="index.html"><span class="mark">${MARK}</span><span class="bt"><strong>الفهرست</strong><small>ALFIHRIST</small></span></a>
      <p>فهرس ${num(total)} سجل من مستودعات مفتوحة، بحث عربي في العنوان والمؤلف والجهة.</p>
    </div>
    <div class="fcol"><h4>المحتوى</h4><ul>
      <li><a href="theses.html">الرسائل العلمية</a></li>
      <li><a href="books.html">الكتب والمخطوطات</a></li>
      <li><a href="articles.html">المقالات العلمية</a></li>
      <li><a href="magazines.html">المجلات العلمية</a></li>
      <li><a href="patents.html">براءات الاختراع</a></li>
    </ul></div>
    <div class="fcol"><h4>الفهرست</h4><ul>
      <li><a href="isced.html">التصنيف الأكاديمي</a></li>
      <li><a href="universities.html">الجامعات</a></li>
      <li><a href="about.html">عن الفهرست</a></li>
      <li><a href="contact.html">تواصل معنا</a></li>
    </ul></div>
    <div class="fcol"><h4>مبادئنا</h4><ul>
      <li><a href="about.html">بدون تسجيل</a></li>
      <li><a href="about.html">بدون إعلانات</a></li>
      <li><a href="about.html">بدون بيع بيانات</a></li>
      <li><a href="about.html">تحميل من المصدر</a></li>
    </ul></div>
  </div>
  <div class="fbot"><span>© الفهرست — ${esc(SLOGAN)}</span>${SHARE_HTML}<span>${num(unisCount)} جامعة · ${num(new Set((ctx.providers || [])).size || 21)} مستودعًا · 11 مجالًا · آخر تحديث ${BUILD_DATE}</span></div>
</div></footer>

<nav class="bbar" aria-label="تنقل الموبايل">
  <a href="index.html" class="on"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 11 12 4l8 7v9H4z"/></svg>الرئيسية</a>
  <a href="theses.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6"/></svg>الرسائل</a>
  <a href="books.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 4h7v16H4zM13 4h7v16h-7z"/></svg>الكتب</a>
  <a href="articles.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 3h12v18l-6-3-6 3z"/><path d="M9 8h6"/></svg>المقالات</a>
  <a href="isced.html"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 6h16M4 12h16M4 18h10"/></svg>التخصصات</a>
</nav>

<script src="assets/js/site.js?v=${ASSET_V}" defer></script>
<script src="assets/js/page.js?v=${ASSET_V}" defer></script>
<script src="assets/js/loading.js?v=${ASSET_V}"></script>
<script type="module" src="assets/js/search.js?v=${ASSET_V}"></script>
<script>if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})}).catch(function(){});}if(window.caches&&caches.keys){caches.keys().then(function(ks){ks.forEach(function(k){caches.delete(k)})}).catch(function(){})}</script>
</body>
</html>`;
  return html;
}
