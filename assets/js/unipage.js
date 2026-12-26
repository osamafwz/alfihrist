// صفحة جامعة: تبني الهيكل وترسم السجلات
// الصفحة الأولى من شارد data/uni1/<h>.json.gz (٢٥٦ شارد)، وباقي الصفحات من data/uni/<base>.json.gz لو موجود
import { loadJSON } from './gz.js';

const SHARDS = 256;
const shardOf = base => {
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) % 1000003;
  return h % SHARDS;
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shell(head) {
  return `<header class="hdr"><div class="hin">
  <a class="brand" href="../index.html"><span class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z"/><path d="M8 7h8M8 11h6M8 15h4"/></svg></span><span class="bt"><strong>الفهرست</strong><small>ALFIHRIST</small></span></a>
  <nav class="nav" aria-label="التنقل الرئيسي"><a href="../index.html">الرئيسية</a><a href="../books.html">كتب ومخطوطات</a><a href="../theses.html">الرسائل العلمية</a><a href="../articles.html">المقالات العلمية</a><a href="../magazines.html">المجلات العلمية</a><a href="../isced.html">التخصصات</a><a href="../about.html">عن الفهرست</a><a href="../contact.html">تواصل</a></nav>
  <div class="hact"><a class="btn bg bsm" href="../isced.html">التخصصات</a><a class="btn bp bsm" href="../theses.html">بحث</a></div>
</div></header>
<div class="phead"><div class="phead-in">
  <nav class="crumbs"><a href="../index.html">الرئيسية</a><span class="sep">/</span><a href="../universities.html">الجامعات</a><span class="sep">/</span><strong>${esc(head.name)}</strong></nav>
  <h1>${esc(head.name)}</h1>
  ${head.lead ? `<p>${esc(head.lead)}</p>` : ''}
  <div class="meta">${head.meta.map(m => `<span>${m}</span>`).join('')}</div>
</div></div>
<main class="wrap">
  <div class="sec cards" id="uniCards"></div>
  <div class="morewrap"><button class="btn bg" id="uniMore" type="button">المزيد</button></div>
</main>`;
}

function card(t) {
  const [id, title, author, uni, year, deg, lang, topic, abs, src] = t;
  return `<article class="card"><div class="ctop"><h4 class="ct"><a href="../thesis.html?id=${encodeURIComponent(id)}" dir="auto">${esc(title)}</a></h4>`
    + `<div class="badges">${topic ? `<span class="b b-topic">${esc(topic)}</span>` : ''}${deg ? `<span class="b b-deg">${esc(deg)}</span>` : ''}<span class="b b-lang">${esc(lang)}</span></div></div>`
    + `<div class="cm">${author ? `<span class="a">${esc(author)}</span>` : ''}<span>${esc(uni)}</span>${year ? `<span>${esc(year)}</span>` : ''}</div>`
    + (abs ? `<p class="cab">${esc(abs)}</p>` : '')
    + `<div class="cf"><span class="cs">المصدر: <b>${esc(src)}</b></span><div class="ca"><a class="mb dl" href="../thesis.html?id=${encodeURIComponent(id)}">افتح السجل</a></div></div></article>`;
}

function draw(box, items) {
  if (!items || !items.length) return 0;
  const w = document.createElement('div');
  w.innerHTML = items.map(card).join('');
  let n = 0;
  while (w.firstElementChild) { box.appendChild(w.firstElementChild); n++; }
  return n;
}

export async function mount(base, head) {
  const app = document.getElementById('uniApp');
  if (!app) return;
  app.innerHTML = shell(head);
  const box = document.getElementById('uniCards');
  const b = document.getElementById('uniMore');

  const shard = await loadJSON('../data/uni1/' + shardOf(base) + '.json');
  const first = shard && shard[base];
  draw(box, first);

  // باقي الصفحات: ملفات دفعات data/uni/<base>-2.json و -3.json … كل ملف ٢٠ سجل
  // (الملف الواحد القديم data/uni/<base>.json بقى احتياطي لو الدفعات مش منشورة)
  let page = 2, done = false;
  if (b) {
    b.addEventListener('click', async function () {
      if (done) return;
      b.disabled = true; b.textContent = 'جارٍ التحميل…';
      let items = null;
      try { items = await loadJSON('../data/uni/' + base + '-' + page + '.json'); } catch (e) { items = null; }
      if (!Array.isArray(items) || !items.length) {
        // احتياطي: الشكل القديم { '2': [...], '3': [...] }
        try {
          const rest = await loadJSON('../data/uni/' + base + '.json');
          const keys = rest && typeof rest === 'object' ? Object.keys(rest).filter(k => Number(k) === page) : [];
          items = keys.length ? rest[keys[0]] : null;
        } catch (e) { items = null; }
      }
      if (!Array.isArray(items) || !items.length) { done = true; b.remove(); return; }
      const n = draw(box, items);
      page++;
      if (!n) { done = true; b.remove(); return; }
      b.disabled = false; b.textContent = 'المزيد';
    });
    if (!head.m || !first || !first.length) b.remove();
  }
}
