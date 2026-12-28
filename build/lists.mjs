// صفحات القوايم الخمس (الرسائل · الكتب · المقالات · المجلات · البراءات) بتصميم الفهرست الجديد.
// الملفات دي كانت HTML مكتوب بإيد، وبقت بتتولّد من هنا في كل build — عشان التصميم يفضل واحد
// وما يضيعش مع أي rebuild. كل الـ ids اللي assets/js/*.js بيتعلّق بيها محفوظة زي ما هي.
import fs from 'node:fs';
import path from 'node:path';

const readJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fb; } };

const ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const ICON_ARROW = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const ICON_FB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg>';

function fbBand(num, unis, repos, fields) {
  return `  <div class="fb">
    <div class="fbi">${ICON_FB}</div>
    <div class="fbt">
      <h3 data-site="callout.title" data-el="site.callout-title" data-el-name="عنوان بلوك الفهارس">الفهرست لا يستضيف الملفات</h3>
      <p data-site="callout.text" data-el="site.callout-text" data-el-name="نص بلوك الفهارس">الملف يُفتح دائماً عند مصدره في المستودع الجامعي. بلا تسجيل، بلا إعلانات، وبلا بيع للبيانات.</p>
    </div>
    <div class="fbs">
      <div class="fb-s"><b>${num(unis)}</b><span>جامعة</span></div>
      <div class="fb-s"><b>${num(repos)}</b><span>مستودعًا</span></div>
      <div class="fb-s"><b>${num(fields)}</b><span>مجالًا</span></div>
    </div>
  </div>`;
}

export function writeListPages(ctx) {
  const { ROOT, head, header, footer, num, esc, trim, RECS, canonUni, SOURCE_NAME, ASSET_V, GRAND, UNIS, LANG_COUNT, YEARS } = ctx;
  const stats = readJSON(path.join(ROOT, 'data/stats.json'), {});
  const booksMf = readJSON(path.join(ROOT, 'data/books/manifest.json'), {});
  const artMf = readJSON(path.join(ROOT, 'data/art/manifest.json'), {});
  const patMf = readJSON(path.join(ROOT, 'data/patents/manifest.json'), {});
  const journals = readJSON(path.join(ROOT, 'data/art/journals.json'), []);
  const journalsAll = readJSON(path.join(ROOT, 'data/art/journals.json'), []);

  const booksCount = Number(stats.books || booksMf.groups || booksMf.count || 0);
  const artCount = Number(stats.articles || artMf.count || 0);
  const patCount = Number(stats.patents || patMf.count || 0);
  const magCount = Number(stats.magazines || (Array.isArray(journals) ? journals.length : 0));
  const journalNames = Number(artMf.journalCount || 0);
  const repos = Number(stats.repositories || new Set(RECS.map(r => r.source || r.provider).filter(Boolean)).size);
  const fields = Number(stats.fields || 11);
  const pubUnis = Number(stats.universities || UNIS.length);
  const yrs = YEARS.map(v => Number(String(v == null ? '' : v).replace(/[^0-9]/g, '')))
    .filter(n => Number.isFinite(n) && n > 1800 && n < 2100);
  const yrMin = yrs.length ? yrs.reduce((a, b) => (b < a ? b : a)) : 0;
  const yrMax = yrs.length ? yrs.reduce((a, b) => (b > a ? b : a)) : 0;
  const yearRange = yrs.length ? `${yrMin}–${yrMax}` : '';

  const thesisCard = r => {
    const topic = r.topicLinks && r.topicLinks[0] ? r.topicLinks[0].name : '';
    const src = SOURCE_NAME[r.provider] || r.university || '';
    return `<article class="card">
  <div class="ctop">
    <h4 class="ct"><a href="${esc(r.url)}" dir="auto">${esc(trim(r.title, 190))}</a></h4>
    <div class="badges">${topic ? `<span class="b b-topic">${esc(topic)}</span>` : ''}${r.degLabel ? `<span class="b b-deg">${esc(r.degLabel)}</span>` : ''}<span class="b b-lang">${esc(r.langLabel || '')}</span></div>
  </div>
  <div class="cm">${r.author ? `<span class="a">${esc(trim(r.author, 46))}</span>` : ''}<span>${esc(canonUni(r.university))}</span>${r.year ? `<span>${esc(r.year)}</span>` : ''}${r.collegeAr ? `<span>${esc(trim(r.collegeAr, 40))}</span>` : ''}</div>
  ${r.abstract ? `<p class="cab">${esc(trim(r.abstract, 230))}</p>` : ''}
  <div class="cf"><span class="cs">المصدر: <b>${esc(src)}</b></span><div class="ca"><a class="mb dl" href="${esc(r.url)}">افتح السجل</a></div></div>
</article>`;
  };

  const arRecs = RECS.filter(r => !r.language || r.language === 'ar');
  const LIST_BATCH = 20;
  const arSorted = [...arRecs].sort((a, b) => (b.year || 0) - (a.year || 0));
  const defaults = arSorted.slice(0, LIST_BATCH).map(thesisCard).join('\n');
  const listDir = path.join(ROOT, 'data', 'list');
  fs.mkdirSync(listDir, { recursive: true });
  for (let b = 1; b * LIST_BATCH < Math.min(arSorted.length, 200); b++) {
    fs.writeFileSync(path.join(listDir, 'theses-' + (b + 1) + '.json'), JSON.stringify(arSorted.slice(b * LIST_BATCH, (b + 1) * LIST_BATCH).map(thesisCard)));
  }

  const chips = q => [
    ['الذكاء الاصطناعي', 'الذكاء الاصطناعي'], ['الفقه المقارن', 'الفقه المقارن'], ['التنمية المستدامة', 'التنمية المستدامة'],
    ['التعليم المدمج', 'التعليم المدمج'], ['السياسة النقدية', 'السياسة النقدية'],
  ].map(([l, v]) => `<a class="chip" href="${q}?q=${encodeURIComponent(v)}">${l}</a>`).join('');

  const searchForm = (file, inputId, ph) => `  <form class="search searchbox" id="search-form" role="search" action="${file}" method="get" style="max-width:100%;margin-bottom:14px">
    <div class="sf">${ICON_SEARCH}<input id="${inputId}" name="q" type="search" data-el="page.search-input" data-el-name="خانة البحث في الصفحة" data-site-ph="page.search_placeholder" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false" aria-label="${esc(ph)}"></div>
    <button class="sbtn" type="submit">ابحث ${ICON_ARROW}</button>
  </form>`;

  const page = ({ file, h1, desc, meta, body, extraScripts = '', inputId = 'q', ph }) => `${head({
    title: h1, desc, canonical: `${ctx.BASE}/${file}`, rel: '',
  })}
${header('', file)}
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="index.html">الرئيسية</a><span class="sep">/</span><strong>${esc(h1)}</strong></nav>
  <h1>${esc(h1)}</h1>
  <p>${desc}</p>
  <div class="meta">${meta.map(([n, l]) => `<span><b>${n}</b> ${l}</span>`).join('')}</div>
</div></div>
<main class="wrap">
${searchForm(file, inputId, ph)}
${body}
${fbBand(num, pubUnis, repos, fields)}
</main>
${footer('', file)}`;

  /* ---------- الرسائل العلمية ---------- */
  const thesesBody = `  <div class="filters" id="filters"></div>
  <div hidden><h2 id="res-title"></h2><p id="res-sub"></p></div>
  <div class="result-top"><span class="res-count" id="res-count"></span><span class="res-time" id="res-time"></span></div>
  <div class="ld-bar" id="loadbar"><i></i></div>
  <div class="sec cards" id="res-list">
${defaults}
  </div>
  <div class="more-wrap" id="thesesMoreWrap"><button class="res-more" id="thesesMore" type="button" data-next="2">المزيد</button></div>
  <script>
  (function(){
    var b=document.getElementById('thesesMore'); if(!b) return;
    function hide(){ var w=document.getElementById('thesesMoreWrap'); if(w) w.style.display='none'; }
    var f=document.getElementById('search-form'); if(f) f.addEventListener('submit', hide);
    document.addEventListener('thes-list', hide);
    b.addEventListener('click', function(){
      var n=b.getAttribute('data-next'); b.disabled=true; b.textContent='جارٍ التحميل…';
      fetch('data/list/theses-'+n+'.json').then(function(r){return r.ok?r.json():null;}).then(function(items){
        if(!items||!items.length){ b.textContent='لا مزيد'; hide(); return; }
        var box=document.getElementById('res-list');
        items.forEach(function(h){ var w=document.createElement('div'); w.innerHTML=h; if(w.firstElementChild) box.appendChild(w.firstElementChild); });
        if(items.length<20){ b.textContent='لا مزيد'; hide(); return; }
        b.setAttribute('data-next', String(Number(n)+1)); b.disabled=false; b.textContent='المزيد';
      }).catch(function(){ b.disabled=false; b.textContent='المزيد'; });
    });
  })();
  </script>
  <div class="more-wrap"><button class="res-more" id="res-more" type="button" style="display:none">المزيد</button></div>
  <nav class="pager" id="res-pager"></nav>`;

  const thesesMeta = [[num(RECS.length), 'سجل'], [num(pubUnis), 'جامعة'], [num(repos), 'مستودعًا'], [num(LANG_COUNT.ar), 'بالعربية'], [yearRange, 'سنة']];
  const thesesPh = 'ابحث بعنوان الرسالة أو الباحث أو المشرف أو الجامعة…';
  const thesesScripts = `<script src="assets/js/loading.js?v=${ASSET_V}"></script>
<script type="module" src="assets/js/search.js?v=${ASSET_V}"></script>\n<link rel="stylesheet" href="assets/css/isced.css?v=${ASSET_V}">\n<script type="module" src="assets/js/isced-filter.js?v=${ASSET_V}"></script>\n</body>`;

  fs.writeFileSync(path.join(ROOT, 'theses.html'), page({
    file: 'theses.html', h1: 'الرسائل العلمية', inputId: 'q',
    desc: 'رسائل ماجستير ودكتوراه ودبلوم عالي من مستودعات جامعية عربية وأجنبية وفهرس رسائل عربي قديم. البحث بالعنوان والموضوعات والباحث والمشرف والكلية والجامعة والسنة.',
    meta: thesesMeta,
    ph: thesesPh,
    body: thesesBody,
  }).replace('</body>', thesesScripts));

  /* صفحة البحث المستقلة: نفس محرك البحث ونتائجه، بصفحة قائمة بذاتها */
  fs.writeFileSync(path.join(ROOT, 'search.html'), page({
    file: 'search.html', h1: 'البحث', inputId: 'q',
    desc: 'ابحث في الرسائل العلمية بالعنوان أو الباحث أو المشرف أو الكلية أو الجامعة أو الموضوع أو السنة.',
    meta: thesesMeta,
    ph: thesesPh,
    body: thesesBody,
  }).replace('</body>', thesesScripts));

  /* ---------- الكتب والمخطوطات ---------- */
  const booksBody = `  <form class="filters" id="filters" onsubmit="return false">
    <div class="fl"><label for="topic">التخصص</label><select id="topic"><option value="">كل التخصصات</option></select></div>
    <div class="fl"><label for="provider">المكتبة</label><select id="provider"><option value="">كل المكتبات</option></select></div>
    <div class="fl"><label for="lang">اللغة</label><select id="lang"><option value="">كل اللغات</option></select></div>
    <div class="fl"><label for="sort">الترتيب</label><select id="sort">
      <option value="rand" selected>عشوائي</option><option value="new">الأحدث أولاً</option>
      <option value="old">الأقدم أولاً</option><option value="az">أبجديًا بالعنوان</option>
    </select></div>
    <span class="spacer"></span>
    <button class="btn bg bsm" id="reset" type="button">مسح الفلاتر</button>
  </form>
  <div class="res-count" id="rescount"></div>
  <div class="ld-bar" id="loadbar"><i></i></div>
  <div class="sec cards" id="list"></div>
  <div class="more-wrap"><button class="res-more" id="more" type="button">عرض المزيد</button></div>`;

  fs.writeFileSync(path.join(ROOT, 'books.html'), page({
    file: 'books.html', h1: 'الكتب والمخطوطات',
    desc: 'كتب مطبوعة مرقمنة، ومخطوطات مصوّرة، ونصوص كتب من المكتبة الشاملة والوقفية. كل سجل يجمع نسخه من المكتبات المختلفة تحت عمل واحد، مع رابط الملف عند المكتبة الأصلية.',
    meta: [[num(booksCount), 'سجل'], [num(Object.keys(booksMf.providers || {}).length || 16), 'مكتبة ومزوّدًا'], [num(Number(booksMf.withPdf || 0)), 'بملف مباشر']],
    ph: 'ابحث بعنوان الكتاب أو المؤلف أو المكتبة…',
    body: booksBody,
  }).replace('</body>', `<script src="assets/js/loading.js?v=${ASSET_V}"></script>
<script type="module" src="assets/js/books.js?v=${ASSET_V}"></script>\n<link rel="stylesheet" href="assets/css/isced.css?v=${ASSET_V}">\n<script type="module" src="assets/js/isced-filter.js?v=${ASSET_V}"></script>\n</body>`));

  /* ---------- المقالات العلمية ---------- */
  const articlesBody = `  <form class="filters" id="filters" onsubmit="return false">
    <div class="fl"><label for="topic">التخصص</label><select id="topic"><option value="">كل التخصصات</option></select></div>
    <div class="fl"><label for="journal">المجلة</label><select id="journal"><option value="">كل المجلات</option></select></div>
    <div class="fl"><label for="year">السنة</label><select id="year"><option value="">كل السنوات</option></select></div>
    <div class="fl"><label for="sort">الترتيب</label><select id="sort">
      <option value="rand" selected>عشوائي</option><option value="new">الأحدث أولاً</option>
      <option value="cit">الأكثر استشهادًا</option><option value="old">الأقدم أولاً</option>
      <option value="az">أبجديًا بالعنوان</option>
    </select></div>
    <span class="spacer"></span>
    <button class="btn bg bsm" id="reset" type="button">مسح الفلاتر</button>
  </form>
  <div class="res-count" id="rescount"></div>
  <div class="ld-bar" id="loadbar"><i></i></div>
  <div class="sec cards" id="list"></div>
  <div class="more-wrap"><button class="res-more" id="more" type="button">عرض المزيد</button></div>`;

  // Bundle 3 year quarantine: static meta must not show 1013–2520.
  const artYears = artMf.years ? Object.keys(artMf.years)
    .filter(y => /^\d{4}$/.test(y) && +y >= 1500 && +y <= new Date().getFullYear() + 1)
    .map(Number) : [];
  fs.writeFileSync(path.join(ROOT, 'articles.html'), page({
    file: 'articles.html', h1: 'المقالات العلمية',
    desc: 'مقالات من دوريات ومؤتمرات علمية عبر معرّف DOI أو معرّف ASJP، مع بحث بالعنوان والمؤلفين، وتصفية حسب المجلة والسنة والتخصص، ووصول مباشر إلى الملف عند الناشر.',
    meta: [[num(artCount), 'مقالة'], [num(journalNames || 3886), 'مجلة'], [num(Number(artMf.withPdf || 0)), 'برابط PDF'], artYears.length ? [`${Math.min(...artYears)}–${Math.max(...artYears)}`, ''] : ['', '']].filter(x => x[0]),
    ph: 'ابحث بعنوان المقالة أو المؤلف أو المجلة…',
    body: articlesBody,
  }).replace('</body>', `<script src="assets/js/loading.js?v=${ASSET_V}"></script>
<script type="module" src="assets/js/articles.js?v=${ASSET_V}"></script>\n<link rel="stylesheet" href="assets/css/isced.css?v=${ASSET_V}">\n<script type="module" src="assets/js/isced-filter.js?v=${ASSET_V}"></script>\n</body>`));

  /* ---------- المجلات العلمية ---------- */
  const magAll = (Array.isArray(journalsAll) ? journalsAll : []).map(([name, n]) => [String(name), String(n)]);
  // Bundle 3 guard: journal counts can never sum above the article total.
  const magSum = magAll.reduce((a, [, n]) => a + (Number(n) || 0), 0);
  if (artCount && magSum > artCount) throw new Error(`journals sum ${magSum} > articles ${artCount}: double-count in journals.json`);
  const sourceKind = name => /arxiv/i.test(name) ? 'مستودع مسودات'
    : /who[_ ]?emro/i.test(name) ? 'منظمة دولية'
    : /^iasj-journal-\d+$/.test(name) ? 'مجلة (معرّف IASJ)'
    : /^https?:\/\//.test(name) ? 'مصدر إلكتروني'
    : /university|جامعة|polytechnic/i.test(name) ? 'جامعة/مؤسسة' : 'مجلة';
  const MAG_BATCH = 20;
  // الصف بيتولد بنص ظاهر (نفس شكل كارت magazines.js) — الصفحة تبقى مقروءة قبل/بدون جافاسكريبت
  const fmtN = v => { const k = Number(String(v == null ? '' : v).replace(/[^0-9]/g, '')); return Number.isFinite(k) && k ? k.toLocaleString('en-US') : String(v == null ? '' : v); };
  const magCard = (name, n) => `<div class="ctop"><h4 class="ct"><bdi class="mag-name">${esc(name)}</bdi></h4>`
    + `<div class="badges"><span class="b b-type">${esc(sourceKind(name))}</span></div></div>`
    + (n ? `<div class="cm"><span class="mag-count">${esc(fmtN(n))} مقالة</span></div>` : '')
    + `<div class="cf"><span class="cs"></span><div class="ca"><a class="mb dl" href="articles.html?journal=${encodeURIComponent(name)}">عرض المقالات</a></div></div>`;
  const magRow = ([name, n]) => `<div class="mag-row card" data-ready="1" data-n="${esc(name)}" data-c="${esc(n)}">${magCard(name, n)}</div>`;
  const magRows = magAll.slice(0, MAG_BATCH).map(magRow).join('\n');
  const magDir = path.join(ROOT, 'data', 'list');
  fs.mkdirSync(magDir, { recursive: true });
  fs.writeFileSync(path.join(magDir, 'mags-all.json'), JSON.stringify(magAll));
  for (let b = 1; b * MAG_BATCH < magAll.length; b++) {
    fs.writeFileSync(path.join(magDir, 'mags-' + (b + 1) + '.json'), JSON.stringify(magAll.slice(b * MAG_BATCH, (b + 1) * MAG_BATCH).map(magRow)));
  }
  const magsBody = `  <div class="res-count" id="rescount">${num(magCount)} مجلة — أعرض ${num(MAG_BATCH)} أولًا، وابحث بالاسم لإظهار الباقي.</div>
  <div class="sec" id="ml">
${magRows}
  </div>
  <div class="more-wrap" id="magMoreWrap"><button class="res-more" id="magMore" type="button" data-next="2">المزيد</button></div>
`;
  fs.writeFileSync(path.join(ROOT, 'magazines.html'), page({
    file: 'magazines.html', h1: 'المجلات العلمية', inputId: 'mq',
    desc: 'قائمة أسماء الدوريات المفهرسة في الفهرست مع عدد المقالات المعلن لكل مجلة. اضغط على أي مجلة لتنتقل إلى قائمة مقالاتها داخل عائلة المقالات العلمية.',
    meta: [[num(magCount), 'مجلة'], [num(journalNames || 3886), 'اسم مجلة في الفهرس الكامل'], ['بحث', 'بالاسم بضغطة']],
    ph: 'ابحث باسم المجلة…',
    body: magsBody,
  }).replace('<button class="sbtn" type="submit">ابحث ', '<button class="sbtn" type="submit">ابحث الآن ')
    .replace('</body>', `<script src="assets/js/loading.js?v=${ASSET_V}"></script>\n<script type="module" src="assets/js/magazines.js?v=${ASSET_V}"></script>\n</body>`));

  /* ---------- براءات الاختراع ---------- */
  const patentsBody = `  <form class="filters" id="filters" onsubmit="return false">
    <div class="fl"><label for="provider">الجهة المالكة</label><select id="provider"><option value="">كل الجهات المالكة</option></select></div>
    <div class="fl"><label for="subject">الموضوع (IPC)</label><select id="subject"><option value="">كل الموضوعات</option></select></div>
    <div class="fl"><label for="lang">اللغة</label><select id="lang"><option value="">كل اللغات</option></select></div>
    <div class="fl"><label for="sort">الترتيب</label><select id="sort">
      <option value="new" selected>الأحدث أولاً</option><option value="old">الأقدم أولاً</option><option value="az">أبجديًا بالعنوان</option>
    </select></div>
    <span class="spacer"></span>
    <button class="btn bg bsm" id="reset" type="button">مسح الفلاتر</button>
  </form>
  <div class="res-count" id="rescount"></div>
  <div class="ld-bar" id="loadbar"><i></i></div>
  <div class="sec cards" id="list"></div>
  <div class="more-wrap"><button class="res-more" id="more" type="button">عرض المزيد</button></div>`;

  const patYears = patMf.years ? Object.keys(patMf.years).map(Number).filter(Boolean) : [];
  fs.writeFileSync(path.join(ROOT, 'patents.html'), page({
    file: 'patents.html', h1: 'براءات الاختراع',
    desc: 'براءات مسجّلة في مصر من مصدرين: WIPO PATENTSCOPE وGoogle Patents. بحث في العنوان والمخترعين والجهة المالكة، مع روابط للوثيقة عند المصدر.',
    meta: [[num(patCount), 'براءة'], patYears.length ? [`${Math.min(...patYears)}–${Math.max(...patYears)}`, ''] : ['', '']].filter(x => x[0]),
    ph: 'ابحث بعنوان البراءة أو المخترع أو الجهة…',
    body: patentsBody,
  }).replace('</body>', `<script src="assets/js/loading.js?v=${ASSET_V}"></script>
<script type="module" src="assets/js/patents.js?v=${ASSET_V}"></script>\n</body>`));

  return { booksCount, artCount, patCount, magCount };
}
