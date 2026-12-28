import { tokenize, variants, shardFile, norm, keyFor } from './text.js?v=9c589e3f8a';
import { loadJSON, loadJSONQuick, loadJSONPlain } from './gz.js?v=20261228bundles';
import { showZeroHint, clearHint, renderGroups, renderFamCards, renderTypeBar, loadMergedHome } from './xfam.js?v=20261228bundles';
import { thesisCard } from './rcard.js?v=9c589e3f8a';

window.__SEARCH_BUILD = 'ov-progress-8-mergeq';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cache = new Map();
// بحث الرئيسية محجوب بالهيكل لحد اكتمال جميع الأقسام في xfam؛ أي إنهاء
// وسيط من مسار الرسائل ممنوع يكشف النتائج أو يقفل الهيكل بدري.
function endLoad() {
  if (document.body.classList.contains('home') && document.body.classList.contains('fh-gating')) return;
  if (window.FHLOAD) window.FHLOAD.end();
  else { const lb = $('#loadbar'); if (lb) lb.classList.remove('on'); }
}
function releaseLoad() {
  document.body.classList.remove('fh-gating');
  if (window.FHLOAD && window.FHLOAD.release) window.FHLOAD.release();
  else if (window.FHLOAD) window.FHLOAD.end();
}
const WEIGHT = { title: 8, subjects: 4, author: 3, supervisor: 3, college: 2, year: 2, abstract: 1 };
const FIELD = 0x7f;
const maskWeight = m => {
  m &= FIELD;
  let w = 0;
  if (m & 1) w = Math.max(w, WEIGHT.title);
  if (m & 8) w = Math.max(w, WEIGHT.subjects);
  if (m & 2) w = Math.max(w, WEIGHT.author);
  if (m & 4) w = Math.max(w, WEIGHT.supervisor);
  if (m & 16) w = Math.max(w, WEIGHT.college);
  if (m & 64) w = Math.max(w, WEIGHT.year);
  if (m & 32) w = Math.max(w, WEIGHT.abstract);
  return w || 1;
};
const topicOfMask = m => ((m >> 10) & 15) - 1;
const yearOfMask = m => { const v = (m >> 14) & 127; return v ? v + 1899 : 0; };  // 0 = غير محددة
const uniOfMask = m => (m >> 21) & 255;

let MANIFEST_READY = null;

const state = { q: '', lang: '', deg: '', topic: '', uni: '', year: '', sort: 'rel', page: 1, per: (window.SITE && window.SITE.limits && +window.SITE.limits.cards_per_page) || 20, rows: [], cand: [], masks: new Map(), mode: 'all', relax: '',
  manifest: null, split: [], seq: 0, toks: [], t0: 0, docMap: {}, docShards: 512, cards: false, cardsPer: 64 };

function wordsHighlight(text, toks) {
  if (!text) return '';
  return String(text).split(/([^\p{L}\p{N}]+)/u).map(p => {
    const n = norm(p);
    if (!n) return esc(p);
    // تطابق حرفي أو مع سابقة «ال/وال/بال…» بس — مفيش تظليل لكلمة مش مطابقة
    const hit = toks.some(t => n === t || variants(n).includes(t) || variants(t).includes(n));
    return hit ? '<mark>' + esc(p) + '</mark>' : esc(p);
  }).join('');
}
function snippet(abstract, toks, width = 44) {
  if (!abstract) return '';
  const words = String(abstract).split(/\s+/).filter(Boolean);
  let at = -1;
  for (let i = 0; i < words.length && at < 0; i++) {
    const n = norm(words[i]);
    if (toks.some(t => n.startsWith(t) || variants(n).includes(t))) at = i;
  }
  if (at < 0) at = 0;
  const from = Math.max(0, at - 10), to = Math.min(words.length, from + width);
  let out = words.slice(from, to).join(' ');
  if (from > 0) out = '… ' + out;
  if (to < words.length) out += ' …';
  return wordsHighlight(out, toks);
}
const docShardOf = id => Number(id) % state.docShards;
// فهرس الكروت المضغوط (لو منشور): شظية لكل 64 سجل بالمعرّف — ~9 كيلو بدل 43
const cardShardOf = id => Math.floor(Number(id) / (state.cardsPer || 64));

// كاش دائم للشظايا: الفلترة وإعادة البحث ما يعيدوش تنزيل نفس الشظايا.
// 1,200 شظية × ~23 كيلو ≈ 27 ميجا كحد أقصى، وبعدها بنقفل الأقدم.
const SHARD_CACHE = new Map();
const SHARD_MAX = 1200;
async function shardCached(path, quick) {
  if (SHARD_CACHE.has(path)) { const v = SHARD_CACHE.get(path); SHARD_CACHE.delete(path); SHARD_CACHE.set(path, v); return v; }
  const j = quick ? await loadJSONQuick(path, 20000) : await loadJSON(path);
  if (j) {
    SHARD_CACHE.set(path, j);
    if (SHARD_CACHE.size > SHARD_MAX) SHARD_CACHE.delete(SHARD_CACHE.keys().next().value);
  }
  return j;
}

// شظية فشلت (مهلة أو 404 لحظي) ما تتعلّمش «تمّت» — وإلا السجلات بتاعتها تضيع للأبد
// وكانت الفلترة بتعرض عدّاد كامل وكروت ناقصة (٣ من ٢٠).
async function loadCardShard(n, onShard) {
  if (!Number.isFinite(Number(n))) return;   // معرّف مش رقمي: مفيش شظية كارت ليه (كان بيطلب NaN.json ويفشل)
  const key = 'c' + n;
  if (state.docMap[key]) return;
  let j = await shardCached('search/cards/' + n + '.json', true);
  if (!j) { j = await shardCached('search/cards/' + n + '.json', true); }   // محاولة تانية
  if (j) { state.docMap[key] = true; Object.assign(state.docMap, j); if (onShard) { try { onShard(); } catch (e) {} } }
}

async function loadDocShard(n) {
  const key = 's' + n;
  if (state.docMap[key]) return;
  let j = await shardCached('search/docs/' + n + '.json');
  if (!j) { j = await shardCached('search/docs/' + n + '.json'); }
  if (j) { state.docMap[key] = true; Object.assign(state.docMap, j); }
}

const missingOf = ids => ids.filter(id => !state.docMap[id] && !state.docMap[String(id)]);

async function ensureDocs(ids, onShard) {
  if (state.cards) {
    const need = new Set(ids.map(cardShardOf).filter(n => !state.docMap['c' + n]));
    await Promise.all([...need].map(n => loadCardShard(n, onShard)));
    // الشظايا اللي فشلت: محاولة تانية بعد ما الباقي خلص (الضغط على الشبكة كان سبب الفشل)
    let miss = missingOf(ids);
    if (miss.length) {
      await Promise.all([...new Set(miss.map(cardShardOf).filter(n => !state.docMap['c' + n]))].map(n => loadCardShard(n, onShard)));
      miss = missingOf(ids);
    }
    // لو لسه ناقص، نرجع للمسار القديم للسجلات دي بس
    if (miss.length) await legacyDocs(miss);
    return;
  }
  await legacyDocs(ids);
}

async function legacyDocs(ids) {
  const need = new Set(ids.map(docShardOf).filter(n => !state.docMap['s' + n]));
  await Promise.all([...need].map(loadDocShard));
  const miss = missingOf(ids);
  if (miss.length) {
    await Promise.all([...new Set(miss.map(docShardOf).filter(n => !state.docMap['s' + n]))].map(loadDocShard));
  }
}

let skTimer = null;
function homeSk(on) {
  const el = document.getElementById('fam-cards');
  if (!el) return;
  clearTimeout(skTimer);
  if (!on) { if (el.querySelector('.sk-fam')) { el.innerHTML = ''; el.hidden = true; } return; }
  skTimer = setTimeout(() => {
    if (el.querySelector('a.famcard')) return;
    const one = '<div class="famcard sk-fam" aria-hidden="true"><i class="sk-line w60"></i><i class="sk-line w40"></i></div>';
    el.innerHTML = '<div class="wrap"><div class="famcards-grid">' + one + one + one + '</div></div>';
    el.hidden = false; el.setAttribute('aria-busy', 'true');
  }, 150);
}

async function famLive(q) {
  // نداء أحدث (بحث جديد أو مسح) يلغي أي famLive قديم لسه مستني،
  // فميرسمش نتائج استعلام اتمسح فوق الصفحة المستعادة.
  const mySeq = (window.__famLiveSeq = (window.__famLiveSeq || 0) + 1);
  const isHome = document.body.classList.contains('home');
  const v = String(q || '').trim();
  // قاعدة المولى (١٦ ديسمبر): صفحة النتائج = مربع البحث + أزرار الأقسام + النتائج، من غير الكروت الكبيرة.
  // فأثناء البحث على الرئيسية: نخفي كروت العائلات وما نحسبش أي عائلات — النتائج بس.
  if (isHome && v) {
    // بحث الرئيسية من جميع الأقسام (أمر المالك ٢٧ ديسمبر): نخفي كروت العائلات الكبيرة بس،
    // ونكمّل لتحت عشان شريط الأقسام والسرد الموحّد يشتغلوا بعد رسم الرسائل.
    const fc = document.getElementById('fam-cards'); if (fc) { fc.hidden = true; fc.setAttribute('aria-busy', 'false'); }
    const em = document.getElementById('fam-empty'); if (em) em.remove();
    homeSk(false);
    const rs = document.getElementById('results');
    if (rs) { rs.hidden = false; rs.style.display = ''; }
    // بحث جديد: نمسح سرد الاستعلام اللي فات فورًا عشان ما تظهرش أعداد قديمة
    const ml = document.getElementById('mlist-wrap'); if (ml) ml.innerHTML = '';
    const tb = document.getElementById('typebar'); if (tb) tb.innerHTML = '';
    window.__mergedTotal = null;
  }
  if (isHome && !v) { const fc = document.getElementById('fam-cards'); if (fc) fc.hidden = false; }
  // السرد الموحّد (كتب/مقالات/مجلات/براءات) يبدأ فورًا بالتوازي مع بحث
  // الرسائل: انتظاره انتهاء رسم الرسائل كان يعلّق كروت الكتب/المقالات
  // ٣٠-٩٠ ثانية رغم وصول الأعداد. الطابور ذو الأولوية ينظّم المزاحمة.
  if (isHome && v) { renderTypeBar(v, 'all').catch(e => console.warn('[alfihrist] renderTypeBar early failed', e)); }
  if (v && !isHome) { const mark = window.__searchIdle || 0; const t0 = Date.now();
    const thesReady = () => {
      const tc = window.__thesCounts, tl = window.__thesList;
      return (tc && String(tc.q || '').trim() === v) || (tl && String(tl.q || '').trim() === v);
    };
    while (!thesReady() && (window.__searchIdle || 0) === mark && Date.now() - t0 < 20000) {
      await new Promise(r => setTimeout(r, 150));
    } }   // البوابة للبحث بس — الرئيسية الفاضية تعرض كروت العائلات فورًا
  if (mySeq !== window.__famLiveSeq) return;
  try { await renderFamCards(v); } catch (e) {}
  if (mySeq !== window.__famLiveSeq) return;
  if (isHome) { try { await renderTypeBar(v, 'all'); } catch (e) {} }
  if (mySeq !== window.__famLiveSeq) return;
  { const fc = document.getElementById('fam-cards'); if (fc) fc.removeAttribute('aria-busy'); homeSk(false); }
  if (!isHome) return;
  const old = document.getElementById('fam-empty');
  if (old) old.remove();
  if (!v) return;
  const el = document.getElementById('fam-cards');
  if (el && !el.hidden && el.querySelector('a.famcard')) return;
  // لو السرد الموحّد فيه نتائج أو كارت صفر مش محتاجين رسالة «مفيش نتائج» تانية
  if (document.querySelectorAll('.mlist-wrap .card, .mlist-wrap .mlist-zero').length) return;
  const msg = document.createElement('p');
  msg.id = 'fam-empty';
  msg.style.cssText = 'text-align:center;color:var(--soft,#6b7280);font-size:14.5px;padding:14px 16px;margin:0';
  msg.textContent = 'لا توجد نتائج للكلمة «' + v + '» في الفهرست. جرّب كلمة أقل أو أعم.';
  const anchorEl = el || document.querySelector('.hero') || document.body;
  anchorEl.insertAdjacentElement('afterend', msg);
}

async function docsFallback() {
  const rl = $('#res-list'), rc = $('#res-count');
  const out = [];
  for (let n = 0; n < 4 && out.length < 20; n++) {
    let d = null;
    try { d = await shardCached('search/docs/' + n + '.json'); } catch (e) { d = null; }
    if (!d) continue;
    for (const id in d) {
      if (out.length >= 20) break;
      const rec = d[id];
      if (!rec) continue;
      try { const h = thesisCard(rec, []); if (h) out.push(h); } catch (e) {}
    }
  }
  state.shown = null;
  if (rl) rl.innerHTML = out.join('');
  if (rc) rc.innerHTML = out.length
    ? 'فهرس البحث مش متاح دلوقتي — بنعرض ' + out.length.toLocaleString('en-US') + ' سجل من الأرشيف'
    : 'تعذّر تحميل فهرس البحث دلوقتي — <a href="">إعادة المحاولة</a>';
  const rt = $('#res-title'); if (rt) rt.textContent = 'نتائج البحث';
  releaseLoad();
}

async function runSearch(q) {
  // المانيفست بيوصل بعد التحميل؛ أي بحث بيبدأ قبل وصوله لازم يستناه
  if (!state.manifest && MANIFEST_READY) { try { await MANIFEST_READY; } catch {} }
  const seq = ++state.seq;
  const toks = tokenize(q).filter(t => !['ال','وال','بال','كال','فال','لل'].includes(t));
  state.q = q;
  // الرئيسية: مطابقة تامة بس
  if (document.body.classList.contains('home')) { state.mode = 'all'; state.relax = ''; }
  document.body.classList.toggle('searching', toks.length > 0);
  const rsEl = document.getElementById('results');
  const isHome = document.body.classList.contains('home');
  if (rsEl) rsEl.hidden = toks.length === 0;   // ممنوع نخفي قسم النتائج على الرئيسية وقت البحث — كان بيطلع صفحة فاضية
  const tpEl2 = document.getElementById('topics'); if (tpEl2) tpEl2.hidden = toks.length > 0;
  if (isHome && toks.length) homeSk(true);
  famLive(q);
  if (!toks.length) {
    // المسح يعيد الرئيسية لحالتها الأولى كاملة: إلغاء أي بحث جارٍ، إزالة
    // الشريط والسرد وكارت الصفر والتلميحات، واستعادة الأقسام والرابط بلا q.
    releaseLoad();
    if (state.shownTimer) { clearInterval(state.shownTimer); state.shownTimer = null; }
    state.ovPending = false; state.ovTimedOut = false; state.ovPartial = 0;
    state.cand = []; state.toks = []; state.shown = null; state.page = 1;
    state.lang = ''; state.deg = ''; state.topic = ''; state.uni = ''; state.year = '';
    state.sort = 'rand'; state.mode = 'all'; state.relax = '';
    window.__mergedTotal = null;
    window.__thesList = null; window.__thesCounts = null;
    window.__searchIdle = Date.now();
    renderTypeBar('');
    loadMergedHome('');
    ['mlist-wrap', 'typebar', 'fam-empty'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
    document.querySelectorAll('.search-hint, #xfam-hint').forEach(e => e.remove());
    ['res-list', 'filters', 'res-pager'].forEach(id => { const e = document.getElementById(id); if (e) e.style.display = ''; });
    const more0 = $('#res-more');
    if (more0) { more0.style.display = 'none'; more0.onclick = null; }
    $('#res-list').innerHTML = window.__DEFAULT_CARDS || '';
    $('#res-count').textContent = '';
    const rt0 = $('#res-time'); if (rt0) rt0.textContent = '';
    $('#filters').innerHTML = '';
    const pg0 = $('#res-pager'); if (pg0) pg0.innerHTML = '';
    const t0el = $('#res-title'), s0el = $('#res-sub');
    if (t0el) t0el.textContent = window.__DEFAULT_TITLE || '';
    if (s0el) s0el.textContent = window.__DEFAULT_SUB || '';
    const fc0 = document.getElementById('fam-cards');
    if (fc0) { fc0.hidden = false; fc0.removeAttribute('aria-busy'); }
    history.replaceState(null, '', location.pathname);
    return;
  }
  const t0 = performance.now();
  if (isHome && window.FHLOAD && window.FHLOAD.hold) window.FHLOAD.hold();
  if (window.FHLOAD) window.FHLOAD.begin(document.getElementById('res-list')); else $('#loadbar').classList.add('on');
  const N = (state.manifest && state.manifest.count) || 0;
  const keys = new Set();
  const plan = toks.map((t, i) => {
    const vs = variants(t);
    vs.forEach(v => keys.add(keyFor(v, state.split)));
    return { tok: t, vs, last: i === toks.length - 1 };
  });
  const buckets = {};
  await Promise.all([...keys].map(async k => { buckets[k] = await loadJSON('search/idx/' + shardFile(k) + '.json'); }));
  if (seq !== state.seq) return;
  // الكلمات الشائعة مقسومة: الشظية الأساسية فيها أول ٢٠٠ سجل والباقي في شظايا _ov.
  // الشظايا دي بتبقى عشرات وبتاخد دقايق على كلمة واسعة، فمش بنستناها قبل أول رسم:
  // بنرسم أول ٢٠ من الأساسي فورًا، والباقي بيتجمّع في الخلفية ويصحّح العدّاد.
  const ovJobs = {};
  for (const k of keys) {
    const b = buckets[k];
    if (!b) continue;
    const need = new Set();
    for (const p of plan) for (const v of p.vs) {
      const post = b[v];
      if (post && post.p) for (const n of post.p) need.add(n);
    }
    if (need.size) ovJobs[k] = [...need];
  }
  // عدّاد الحد الأدنى: بنعيد الحساب كل ٤٠٠ مللي على اللي وصل من _ov ونعرضه بـ«+»
  let ovPaintAt = 0;
  const ovStart = performance.now();
  const ovPartialPaint = () => {
    const now = performance.now();
    // الرقم الجزئي بـ«+» ما يظهرش قبل ٣ ثواني من بداية الدمج:
    // الاستعلام السريع يعدّي «…» → الرقم النهائي على طول، والبطيء بس هو اللي يشوف «+»
    if (now - ovStart < 3000) return;
    if (now - ovPaintAt < 400) return;
    ovPaintAt = now;
    if (seq !== state.seq) return;
    let n = 0;
    try { n = computeCand(plan, buckets, N).cand.size; } catch (e) { return; }
    if (!n || n <= (state.ovPartial || 0)) return;
    const rc = document.querySelector('#res-count');
    if (!rc || !(state.ovPending && state.ovSeq === state.seq && !state.ovTimedOut)) return;
    state.ovPartial = n;
    rc.innerHTML = '<b>' + n.toLocaleString('en-US') + '+</b> نتيجة لـ <span class="q">«' + esc(state.q.trim()) + '»</span>';
  };
  const ovPromise = mergeOverlays(ovJobs, buckets, ovPartialPaint);
  const ovPending = Object.keys(ovJobs).length > 0;
  let shardFailedBase = [...keys].some(k => !buckets[k]);
  // شظية واحدة ناقصة (404 أو خطأ شبكة) مش سبب لفشل البحث كله — كان بيطلع «تعذّر» أو صفر
  // لمجرد إن متغيّر واحد زي «الصحه» شظيته مش موجودة. بنعيد المحاولة مرة للشظايا الناقصة،
  // وبعدها نكمّل باللي وصل؛ الفشل الحقيقي = مفيش أي شظية اتلقت.
  if (shardFailedBase) {
    const miss = [...keys].filter(k => !buckets[k]);
    await Promise.all(miss.map(async k => {
      try {
        const j = await loadJSON('search/idx/' + shardFile(k) + '.json?v=' + Date.now());
        if (j) buckets[k] = j;
      } catch (e) { /* نسيبها ناقصة */ }
    }));
    if (seq !== state.seq) return;
    shardFailedBase = [...keys].every(k => !buckets[k]);
  }

  let res = computeCand(plan, buckets, N);
  let ovOk = true;
  // نتائج قليلة (أو مفيش): هنا نستنى الشظايا الإضافية لأننا محتاجينها فعلاً
  if (res.cand.size < state.per && ovPending) {
    ovOk = await ovPromise;
    if (seq !== state.seq) return;
    res = computeCand(plan, buckets, N);
  }
  const masks = res.masks;
  const cand = res.cand;
  // أي شظية مطلوبة ما وصلتش: الصفر بعدها مش «مفيش نتائج» — دي مشكلة تحميل.
  // بس لو المفتاح مش موجود أصلًا في مانيفست الفهرس، يبقى الكلمة مش في الداتا: «لا نتائج» صح.
  const manKeys = new Set((state.manifest && state.manifest.keys) || []);
  const anyShardMissing = [...keys].some(k => !buckets[k] && (manKeys.size === 0 || manKeys.has(k)));
  const shardFailed = shardFailedBase || (ovPending && !ovOk) || anyShardMissing;
  if (!cand.size) {
    // الصفر هنا سببه فشل تحميل جزء من الفهرس: نقول «تعذّر البحث» بصراحة
    if (shardFailed) { docsFallback(); return; }
    // الرئيسية: مطابقة تامة ١٠٠٪ — مفيش بادئة ولا «أي كلمة» ولا أي توسيع
    if (document.body.classList.contains('home')) {
      // صفر في الرسائل مش صفر في الفهرست: السرد الموحّد لازم يفضل يدوّر في باقي العائلات
      window.__thesList = { q: state.q.trim(), total: 0, rows: [], layerCounts: [0, 0, 0, 0] };
      window.__thesFetch = async () => ({ total: 0, layerCounts: [0, 0, 0, 0], next: 0, rows: [] });
      window.__thesCounts = { q: state.q, total: 0, ma: 0, phd: 0 };
      document.dispatchEvent(new CustomEvent('thes-list'));
      document.dispatchEvent(new CustomEvent('thes-counts'));
      const rc0 = $('#res-count');
      if (rc0) rc0.innerHTML = 'جارٍ البحث في جميع الأقسام عن <span class="q">«' + esc(state.q.trim()) + '»</span>…';
      const rt0 = $('#res-time'); if (rt0) rt0.textContent = '';
      const rl0 = $('#res-list'); if (rl0) rl0.innerHTML = '';
      window.__searchIdle = Date.now();   // famLive هيكمل ويرسم السرد الموحّد (مصدر واحد للنداء)
      endLoad();
      return;
    }
    // مطابقة تامة: كل الكلمات بس — مفيش بادئة ولا «أي كلمة»
    renderEmpty();
    return;
  }
  state.masks = masks;
  // مطابقة العنوان/المؤلف/الجهة/الدرجة/اللغة بس — السجلات اللي مطابقتها من الملخص بس بتتشال
  state.cand = [...cand.entries()]
    .map(([d, meta]) => ({ d, score: meta.score, m: masks.get(d) || 0, layer: res.layers.get(d) ?? 2 }))
    .filter(c => (c.m & FIELD) !== 32);
  state.t0 = t0;
  state.toks = toks;
  state.page = 1;
  state.docMap = {};
  // العدّاد ما يتكتبش برقم الشظية الأساسية: بنستنى دمج _ov للاستعلام ده
  state.ovPending = !!ovPending;
  state.ovSeq = state.seq;
  state.ovTimedOut = false;
  state.ovPartial = 0;
  await applyPhraseBoost();
  buildFacets();
  await renderResults();
  // الشظايا الإضافية بتوصل بعد أول رسم: نصحّح العدّاد والنتايج لما تخلص (لو المستخدم لسه على الصفحة الأولى)
  if (ovPending) {
    // لو _ov اتأخر أكتر من ٨ ثواني: نكتب الرقم المتاح ومعاه «+» بدل ما نستنى للأبد
    const ovTimer = setTimeout(() => {
      if (seq === state.seq && state.ovPending) {
        state.ovTimedOut = true;
        try { paintShown(); } catch (e) {}
      }
    }, 8000);
    ovPromise.then(async () => {
      clearTimeout(ovTimer);
      if (seq !== state.seq) return;
      state.ovPending = false;
      state.ovTimedOut = false;   // _ov وصل: الرقم بقى نهائي
      state.ovPartial = 0;
      const r2 = computeCand(plan, buckets, N);
      if (!r2.cand.size || r2.cand.size <= cand.size) { try { paintShown(); } catch (e) {} return; }
      state.masks = r2.masks;
      state.cand = [...r2.cand.entries()]
        .map(([d, meta]) => ({ d, score: meta.score, m: r2.masks.get(d) || 0, layer: r2.layers.get(d) ?? 2 }))
        .filter(c => (c.m & FIELD) !== 32);
      if (document.body.classList.contains('home')) {
        state.cand.sort((x, y) => (x.layer ?? 3) - (y.layer ?? 3) || (y.boost || 0) - (x.boost || 0) || y.score - x.score);
      }
      if (state.page !== 1) { try { paintShown(); } catch (e) {} return; }
      await renderResults();
    }).catch(() => {
      clearTimeout(ovTimer);
      if (seq === state.seq) { state.ovPending = false; state.ovTimedOut = true; try { paintShown(); } catch (e) {} }
    });
  }
}

// تحميل شظايا الكلمات الشائعة (_ov) ودمجها في الشظايا الأساسية.
// بترجّع true لو كله وصل، false لو فيه جزء فشل.
// نفس الدمج، بس كل جزء بيتدمج أول ما يوصل بدل ما نستنى آخر جزء:
// كده العدّاد يقدر يعرض حد أدنى متزايد في ثواني على الاستعلامات الواسعة.
async function mergeOverlays(jobs, buckets, onPart) {
  const keys = Object.keys(jobs);
  if (!keys.length) return true;
  let ok = true;
  await Promise.all(keys.map(async k => {
    const b = buckets[k];
    if (!b) return;
    await Promise.all(jobs[k].map(async n => {
      const part = await loadJSON('search/idx/' + shardFile(k) + '_ov' + n + '.json');
      if (!part) { ok = false; return; }
      for (const tok in part) {
        const src = part[tok], dst = b[tok];
        if (!dst) { b[tok] = src; continue; }
        for (const d in src) dst[d] = src[d];
      }
      if (onPart) { try { onPart(); } catch (e) {} }
    }));
  }));
  return ok;
}

// حساب المرشّحين من الشظايا المحمّلة (بتتنادى أكتر من مرة: قبل الرسم وبعد وصول الشظايا الإضافية)
function computeCand(plan, buckets, N) {
  const masks = new Map();
  const perToken = [];
  const perTokenMasks = [];
  for (const p of plan) {
    const hits = new Map();
    const hitMasks = new Map();
    const seenTok = new Set();
    p.vs.forEach(v => {
      const k = keyFor(v, state.split);
      const b = buckets[k];
      if (!b) return;
      if (b[v]) {
        const post = b[v];
        if (seenTok.has(v)) return;
        seenTok.add(v);
        const df = (+post['#'] || 0) || (Object.keys(post).length - (post['#'] ? 1 : 0)) || 1;
        const idf = Math.log(1 + N / df);
        for (const d in post) {
          // مفاتيح مش معرّفات سجلات: '#' (عدد النتائج) و'p' (بيانات الشظية [1]).
          // 'p' كان بيتحسب سجل فبيطلب كارت NaN.json ويضيّع كارت من العشرين.
          if (d === '#' || !/^\d+$/.test(d)) continue;
          const m = post[d];
          const s = idf * maskWeight(m);
          if (s > (hits.get(d) || 0)) hits.set(d, s);
          hitMasks.set(d, (hitMasks.get(d) || 0) | m);
          masks.set(d, (masks.get(d) || 0) | m);
        }
      }
    });
    perToken.push(hits);
    perTokenMasks.push(hitMasks);
  }
  const cand = new Map();
  if (perToken.length === 1) {
    perToken[0].forEach((s, d) => cand.set(d, { score: s, hit: 1 }));
  } else if (state.mode === 'any') {
    perToken.forEach((m, i) => m.forEach((s, d) => {
      const cur = cand.get(d) || { score: 0, hit: 0 };
      cand.set(d, { score: cur.score + s * (i === 0 ? 1 : 0.75), hit: cur.hit + 1 });
    }));
  } else {
    perToken[0].forEach((s, d) => {
      let total = s, hit = 1;
      for (let i = 1; i < perToken.length; i++) {
        const v = perToken[i].get(d);
        if (v == null) { hit = -999; break; }
        total += v; hit++;
      }
      if (hit > 0) cand.set(d, { score: total, hit });
    });
  }
  // طبقة الرسالة من ماسك كل كلمة على حدة: كل الكلمات في العنوان (1) أولًا،
  // ثم كلها في المؤلف (2)، ثم عنوان+مؤلف، ثم الباقي (موضوع/كلية/جامعة/
  // ملخص) أخيرًا — مش OR يخلط كلمة عنوان بكلمة مؤلف في طبقة العنوان.
  const layers = new Map();
  for (const d of cand.keys()) {
    if (perTokenMasks.every(m => (m.get(d) || 0) & 1)) layers.set(d, 0);
    else if (perTokenMasks.every(m => (m.get(d) || 0) & 2)) layers.set(d, 1);
    else if (perTokenMasks.every(m => (m.get(d) || 0) & 3)) layers.set(d, 2);
    else layers.set(d, 3);
  }
  return { cand, masks, layers };
}

async function applyPhraseBoost() {
  const qn = norm(state.q).trim();
  if (qn && state.toks.length >= 2) {
    // تعزيز العبارة محتاج شظايا كروت: نرتّب بالطبقة/الصلة أولًا ثم نحدّه
    // بأول ٦٠، عشان العبارة الدقيقة تطلع قبل المتفرقة من غير انتظار الكل
    state.cand.sort((x, y) => (x.layer ?? 3) - (y.layer ?? 3) || y.score - x.score);
    const subset = state.cand.slice(0, Math.max(60, state.per || 20));
    await ensureDocs(subset.map(c => c.d));
    for (const c of state.cand) {
      const doc = state.docMap[c.d];
      if (!doc) { c.boost = 0; continue; }
      const t = norm(doc[0] || ''), a = norm(doc[6] || '');
      c.boost = t.includes(qn) ? 2 : (a.includes(qn) ? 1 : 0);
    }
  }
  if (document.body.classList.contains('home')) {
    // الرئيسية: طبقة العنوان الأساسي عالميًا، ثم المؤلف، ثم الباقي؛
    // وداخل الطبقة الصلة الحالية. ده ترتيب مصدر الرسائل قبل بلوكات الأقسام.
    state.cand.sort((x, y) => (x.layer ?? 3) - (y.layer ?? 3) || (y.boost || 0) - (x.boost || 0) || y.score - x.score);
  } else if (state.toks.length >= 2) {
    const titleHit = c => (c.m & 1) ? 1 : 0;   // مطابقة العنوان تسبق دائمًا
    state.cand.sort((x, y) => titleHit(y) - titleHit(x) || (y.boost || 0) - (x.boost || 0) || y.score - x.score);
  }
}

function renderNoAll() {
  endLoad();
  const rsBox2 = document.getElementById('results');
  if (rsBox2) { rsBox2.hidden = false; setTimeout(function(){ if (rsBox2.hidden) rsBox2.hidden = false; }, 500); }
  const words = state.q.trim();
  $('#res-list').innerHTML = '<li class="res-empty"><strong>لا توجد نتائج مطابقة</strong>' +
    '<span>لا توجد رسالة تحتوي كل كلمات «' + esc(words) + '» معًا.</span>' +
    '<div><a class="es-btn primary" href="theses.html">إزالة الفلتر وعرض الكل</a></div></li>';
  $('#res-count').innerHTML = '0 نتيجة بكل الكلمات لـ <span class="q">«' + esc(words) + '»</span>';
  $('#res-time').textContent = '';
  $('#filters').innerHTML = '';
}

function buildFacets() {
  const f = { lang: { ar: 0, en: 0 }, deg: { 'ماجستير': 0, 'دكتوراه': 0 }, topic: {}, uni: {}, year: {} };
  const names = state.manifest.topics || [];
  const unis = state.manifest.unis || [];
  for (const c of state.cand) {
    if (c.m & 128) f.lang.en++; else f.lang.ar++;
    if (c.m & 256) f.deg['ماجستير']++;
    if (c.m & 512) f.deg['دكتوراه']++;
    const t = topicOfMask(c.m);
    if (t >= 0 && names[t]) f.topic[names[t].name] = (f.topic[names[t].name] || 0) + 1;
    const u = uniOfMask(c.m);
    if (unis[u]) f.uni[u] = (f.uni[u] || 0) + 1;
    const y = yearOfMask(c.m);
    if (y >= 1900 && y <= 2026) f.year[y] = (f.year[y] || 0) + 1;
  }
  state.facets = f;
}

function filtered() {
  return state.cand.filter(c =>
    (!state.lang || ((c.m & 128) ? 'en' : 'ar') === state.lang) &&
    (!state.deg || (c.m & (state.deg === 'دكتوراه' ? 512 : 256))) &&
    (!state.topic || (state.manifest.topics[topicOfMask(c.m)] || {}).name === state.topic) &&
    (!state.uni || String(uniOfMask(c.m)) === state.uni) &&
    (!state.year || String(yearOfMask(c.m)) === state.year));
}

function renderFilters() {
  const f = state.facets, el = $('#filters');
  if (!el || el.hidden) return;
  const langChips = '<span class="fgroup" role="group" aria-label="لغة الرسالة">' +
    '<button class="fchip" data-lang="" aria-pressed="' + (state.lang ? 'false' : 'true') + '">كل اللغات</button>' +
    '<button class="fchip" data-lang="ar" aria-pressed="' + (state.lang === 'ar' ? 'true' : 'false') + '">عربي <span class="n">' + f.lang.ar + '</span></button>' +
    '<button class="fchip" data-lang="en" aria-pressed="' + (state.lang === 'en' ? 'true' : 'false') + '">إنجليزي <span class="n">' + f.lang.en + '</span></button>' +
    '</span>';
  const degs = Object.keys(f.deg).filter(d => f.deg[d] > 0);
  const degSel = degs.length > 1 ? '<select class="fselect" id="f-deg" aria-label="الدرجة"><option value="">كل الدرجات</option>' + degs.map(d => '<option value="' + esc(d) + '"' + (state.deg === d ? ' selected' : '') + '>' + esc(d) + ' (' + f.deg[d] + ')</option>').join('') + '</select>' : '';
  const tops = Object.keys(f.topic).sort((a, b) => f.topic[b] - f.topic[a]);
  const topSel = tops.length > 1 ? '<select class="fselect" id="f-topic" aria-label="الموضوع"><option value="">كل المواضيع</option>' + tops.map(t => '<option value="' + esc(t) + '"' + (state.topic === t ? ' selected' : '') + '>' + esc(t) + ' (' + f.topic[t] + ')</option>').join('') + '</select>' : '';
  const sortSel = '<select class="fselect" id="f-sort" aria-label="الترتيب"><option value="rand"' + (state.sort === 'rand' ? ' selected' : '') + '>عشوائي</option><option value="rel"' + (state.sort === 'rel' ? ' selected' : '') + '>الأكثر صلة</option><option value="new"' + (state.sort === 'new' ? ' selected' : '') + '>الأحدث</option><option value="old"' + (state.sort === 'old' ? ' selected' : '') + '>الأقدم</option></select>';
  const unis = state.manifest.unis || [];
  const uniEntries = Object.keys(f.uni).map(i => [i, f.uni[i], (unis[i] || [])[0] || ''])
    .filter(x => x[2]).sort((a, b) => b[1] - a[1]).slice(0, 80);
  const uniSel = uniEntries.length > 1 ? '<select class="fselect" id="f-uni" aria-label="الجامعة"><option value="">كل الجامعات</option>' +
    uniEntries.map(([i, n, name]) => '<option value="' + i + '"' + (state.uni === i ? ' selected' : '') + '>' + esc(name) + ' (' + n + ')</option>').join('') + '</select>' : '';
  const yearEntries = Object.keys(f.year).map(Number).sort((a, b) => b - a);
  const yearSel = yearEntries.length > 1 ? '<select class="fselect" id="f-year" aria-label="السنة"><option value="">كل السنوات</option>' +
    yearEntries.map(y => '<option value="' + y + '"' + (state.year === String(y) ? ' selected' : '') + '>' + y + '</option>').join('') + '</select>' : '';
  el.innerHTML = langChips + topSel + uniSel + yearSel + degSel + sortSel;
  // شريط الفلاتر يظهر طول ما فيه نتائج — مش مخفي ورا «البحث المخصص»
  if (el.innerHTML.trim()) {
    document.body.classList.remove('cs-closed');
    const csBtn = document.querySelector('.cs-link');
    if (csBtn) csBtn.setAttribute('aria-expanded', 'true');
  }
}

function pagerHTML(cur, total) {
  if (total <= 1) return '';
  const out = [];
  if (cur > 1) out.push('<a href="#" data-page="' + (cur - 1) + '" rel="prev">السابق</a>');
  const wanted = new Set([1, total, cur, cur - 1, cur + 1, cur - 2, cur + 2].filter(n => n >= 1 && n <= total));
  const list = [...wanted].sort((a, b) => a - b);
  let prev = 0;
  for (const n of list) {
    if (n - prev > 1) out.push('<span class="gap">…</span>');
    out.push(n === cur ? '<span class="on" aria-current="page">' + n + '</span>' : '<a href="#" data-page="' + n + '">' + n + '</a>');
    prev = n;
  }
  if (cur < total) out.push('<a href="#" data-page="' + (cur + 1) + '" rel="next">التالي</a>');
  return '<nav class="pager" aria-label="ترقيم الصفحات">' + out.join('') + '</nav>';
}

// عدّاد «المعروض» بيتحسب من الكروت الموجودة في الصفحة فعلاً.
// ليه دالة مستقلة؟ لأن أي رسم جديد بيكتب العدّاد في أوله، ولو اتقطع في النص
// (رسم أحدث بدأ) كان العدّاد بيفضل رقم من غير كروت. الدالة دي بتتصحّح من الواقع دايمًا.
function paintShown() {
  const rc = document.getElementById('res-count');
  if (rc && document.body.classList.contains('home')) {
    const mt = window.__mergedTotal;
    if (mt && mt.q === state.q.trim() && (mt.total || mt.done)) {
      // done: البحث الموحّد خلص (حتى لو صفر أو فيه أقسام فشلت) — بنكتب نتيجته زي ما هي
      if (mt.html) { rc.innerHTML = mt.html; return; }
      rc.innerHTML = '<b>' + (mt.total || 0).toLocaleString('en-US') + '</b> نتيجة في جميع الأقسام لـ <span class="q">«' + esc(mt.q) + '»</span>';
      return;
    }
    if (state.q.trim()) { rc.innerHTML = 'جارٍ البحث في جميع الأقسام عن <span class="q">«' + esc(state.q.trim()) + '»</span>…'; return; }
  }
  const list = document.getElementById('res-list');
  const info = state.shown;
  if (!rc || !list || !info || !info.total) return;
  // _ov لسه بيوصل: مانكتبش رقم الشظية الأساسية
  if (state.ovPending && state.ovSeq === state.seq && !state.ovTimedOut) return;
  const d = [...list.children].filter(e => e.classList && e.classList.contains('card')).length;
  if (!d && info.target > 0) return;   // القائمة لسه بتترسم — مانكتبش «صفر» في النص
  const suffix = d < info.target
    ? ' — المعروض ' + d.toLocaleString('en-US') + ' من ' + info.target.toLocaleString('en-US')
    : (info.total > info.target ? ' — المعروض ' + info.target.toLocaleString('en-US') : '');
  rc.innerHTML = '<b>' + info.total.toLocaleString('en-US') + (state.ovTimedOut ? '+' : '') + '</b> نتيجة لـ <span class="q">«' + esc(info.q) + '»</span>' + suffix;
}

function watchResList() {
  const list = document.getElementById('res-list');
  if (!list || typeof MutationObserver === 'undefined' || list.__watched) return;
  list.__watched = true;
  new MutationObserver(() => { try { paintShown(); } catch (e) {} }).observe(list, { childList: true });
}

async function renderResults() {
  // حارس تسلسل: لو رسم أحدث بدأ، الرسم القديم ما يكتبش فوقه
  const rseq = (state.rseq = (state.rseq || 0) + 1);
  const rows = filtered();
  if (state.sort === 'new') rows.sort((a, b) => yearOfMask(b.m) - yearOfMask(a.m) || b.score - a.score);
  if (state.sort === 'old') rows.sort((a, b) => yearOfMask(a.m) - yearOfMask(b.m) || b.score - a.score);
  const pages = Math.max(1, Math.ceil(rows.length / state.per));
  if (state.page > pages) state.page = pages;
  const slice = rows.slice(0, state.per * state.page);
  // العدّاد والمؤقت بيتكتبوا فورًا قبل أي انتظار — الفلترة تبان لحظية
  const ms = Math.max(1, Math.round(performance.now() - state.t0));
  const rcEl = $('#res-count');
  state.shown = { total: rows.length, target: slice.length, q: state.q.trim() };
  const ovWait = state.ovPending && state.ovSeq === state.seq && !state.ovTimedOut;
  if (rcEl && document.body.classList.contains('home')) rcEl.innerHTML = 'جارٍ البحث في جميع الأقسام عن <span class="q">«' + esc(state.q.trim()) + '»</span>…';
  else if (rcEl) rcEl.innerHTML = ovWait
    ? (state.ovPartial > 0
        ? '<b>' + state.ovPartial.toLocaleString('en-US') + '+</b> نتيجة لـ <span class="q">«' + esc(state.q.trim()) + '»</span>'
        : '<b>…</b> نتيجة لـ <span class="q">«' + esc(state.q.trim()) + '»</span>')
    : (rows.length
      ? '<b>' + rows.length.toLocaleString('en-US') + (state.ovTimedOut ? '+' : '') + '</b> نتيجة لـ <span class="q">«' + esc(state.q.trim()) + '»</span>'
        + (rows.length > slice.length ? ' — المعروض ' + slice.length.toLocaleString('en-US') : '')
      : 'لا نتائج لـ <span class="q">«' + esc(state.q.trim()) + '»</span>');
  // حتى لو الرسم اتقطع بعد كده، العدّاد يتصحح من الكروت اللي على الشاشة في الإطار اللي بعده
  // تصحيح مستمر لمدة ١٢ ثانية بعد كل بحث: أي رسم متأخر بيتصحح تلقائيًا، والعدّاد مايفضلش رقم قديم
  try {
    if (state.shownTimer) clearInterval(state.shownTimer);
    let ticks = 0;
    state.shownTimer = setInterval(() => {
      ticks++;
      try { paintShown(); } catch (e) {}
      if (ticks > 17) { clearInterval(state.shownTimer); state.shownTimer = null; }
    }, 700);
  } catch (e) {}
  const rtEl = $('#res-time');
  if (rtEl) rtEl.textContent = (ms / 1000).toFixed(2) + ' ث';
  window.__thesCounts = { q: state.q, total: rows.length,
    ma: rows.filter(r => r.m & 256).length, phd: rows.filter(r => r.m & 512).length };
  try { if (window.__famSetTheses) window.__famSetTheses(window.__thesCounts); } catch (e) {}
  try { document.dispatchEvent(new CustomEvent('thes-counts')); } catch (e) {}
  // قبل أي انتظار: نمسح النتايج القديمة ونقول إننا بنجهّز — عشان ما نعرضش سجلات مش مطابقة للفلتر الجديد
  const listNow = $('#res-list');
  if (listNow) listNow.innerHTML = '<li class="res-empty res-loading"><strong>جارٍ تجهيز النتائج…</strong>'
    + '<span>بنجهّز السجلات المطابقة للفلتر.</span></li>';
  // رسم تدريجي: الكروت اللي وصلت شظيتها تظهر فورًا، بدل ما نستنى آخر شظية
  let progT = null;
  const paintNow = () => {
    if (rseq !== state.rseq) return;
    const l0 = $('#res-list');
    if (!l0) return;
    const h0 = slice.map(r => { const rec = state.docMap[r.d]; return rec ? thesisCard(rec, wordsHighlight(rec[0], state.toks)) : ''; }).join('');
    if (h0) l0.innerHTML = h0;
  };
  const paintSoon = () => { clearTimeout(progT); progT = setTimeout(paintNow, 60); };
  await ensureDocs(slice.map(r => r.d), paintSoon);
  // سد النقص: لو فيه سجلات لسه مش واصلة، محاولات إضافية قبل الرسم النهائي — الكروت لازم تطلع كاملة
  for (let attempt = 0; attempt < 3; attempt++) {
    const missIds = missingOf(slice.map(r => r.d));
    if (!missIds.length) break;
    if (attempt) await new Promise(r => setTimeout(r, 700));
    await ensureDocs(missIds, paintSoon);
  }
  // استبدال السجلات اللي مالهاش كارت بواحدات تانية من نفس النتائج — بدل ما نعرض ١٩ من ٢٠
  let display = slice.slice();
  let pool = rows.slice(slice.length);
  let pulled = 0;
  for (let round = 0; round < 3; round++) {
    const missCount = missingOf(display.map(r => r.d)).length;
    if (!missCount || !pool.length) break;
    const take = pool.slice(0, Math.min(Math.max(missCount * 2, 4), pool.length));
    pool = pool.slice(take.length);
    pulled += take.length;
    await ensureDocs(take.map(r => r.d), paintSoon);
    const good = take.filter(r => state.docMap[r.d]);
    if (!good.length) continue;
    const out = [];
    let gi = 0;
    for (const r of display) {
      if (state.docMap[r.d]) out.push(r);
      else if (gi < good.length) out.push(good[gi++]);
    }
    display = out.slice(0, slice.length);   // سقف الصفحة: ٢٠ بالظبط
  }
  clearTimeout(progT);
  if (rseq !== state.rseq) { paintShown(); return; }   // رسم أحدث بدأ — ما نكتبش نتيجة قديمة
  // الرئيسية: السرد الموحّد (famLive ← renderTypeBar('all')) هو اللي بيعرض كل الأقسام،
  // فمفيش قسم «عائلات أخرى» منفصل عليها. صفحات البحث الفرعية زي ما هي.
  if (window.__XFAM_ON && document.getElementById('searchPage')) renderGroups(state.q);
  renderFilters();
  const list = $('#res-list');
  const cardsOut = [];
  display.forEach(r => {
    const rec = state.docMap[r.d];
    if (!rec) return;
    const h = thesisCard(rec, wordsHighlight(rec[0], state.toks));
    if (h) cardsOut.push(h);   // كارت فاضي (سجل ناقص) مايتحسبش ضمن المعروض
  });
  const rendered = cardsOut.length;
  const html = cardsOut.join('');
  // شظايا _ov لسه بتوصل: أعداد طبقات الرسائل مجهولة، فالسرد الموحّد يحجز
  // بلوك الرسائل ولا يعرض طبقة أدنى قبل حسم طبقة العنوان في الفهرس كله.
  const layerCounts = ovWait ? null : [0, 1, 2, 3].map(layer => rows.filter(r => (r.layer ?? 3) === layer).length);
  window.__thesList = { q: state.q.trim(), total: rows.length, layerCounts, rows: display.map(r => { const rec = state.docMap[r.d]; return rec ? { k: 'theses', r: rec, t: rec[0], s: rec[3] || rec[1] || '', h: rec[7], layer: r.layer ?? 3 } : null; }).filter(Boolean).slice(0, 24) };
  // الرئيسية: «المزيد» يجيب دفعات رسائل تانية من نفس النتائج المرتبة، بدل رابط يودّي بره
  window.__thesFetch = async (offset, limit) => {
    const part = rows.slice(offset, offset + limit);
    await ensureDocs(part.map(r => r.d));
    return { total: rows.length, layerCounts, next: offset + part.length, rows: part.map(r => { const rec = state.docMap[r.d]; return rec ? { k: 'theses', r: rec, t: rec[0], s: rec[3] || rec[1] || '', h: rec[7], layer: r.layer ?? 3 } : null; }).filter(Boolean) };
  };
  try { document.dispatchEvent(new CustomEvent('thes-list')); } catch (e) {}
  if (list) list.innerHTML = html || '<li class="res-empty"><strong>لا توجد نتائج مطابقة</strong><span>جرّب كلمة أوسع، أو اكتب المصطلح بالإنجليزية، أو أزل عوامل التصفية.</span></li>';
  // العدّاد بيتحسب من الكروت المرسومة فعلاً (DOM) — بيتنادى في آخر الدالة وبعد أي تعديل متأخر
  // بنعدّ كل عنصر مباشر في القائمة عليه كلاس card — سواء <article> أو أي غلاف تاني
  const drawn = () => (list ? [...list.children].filter(e => e.classList && e.classList.contains('card')).length : rendered);
  state.shown = { total: rows.length, target: display.length, q: state.q.trim() };
  const syncShown = paintShown;
  // لو لسه ناقص بعد كل المحاولات: نقول للمستخدم ونعطيه زرار إعادة محاولة
  if (list && drawn() < display.length) {
    const note = document.createElement('li');
    note.className = 'res-empty';
    note.innerHTML = '<strong>' + (display.length - drawn()) + ' سجل مش متاحين دلوقتي</strong>'
      + '<span>ده نقص في تحميل الكروت مش في النتائج نفسها.</span>'
      + '<button type="button" class="mb" id="res-retry">إعادة المحاولة</button>';
    list.appendChild(note);
    const rb = note.querySelector('#res-retry');
    if (rb) rb.onclick = () => {
      for (const k of Object.keys(state.docMap)) { if (k[0] === 'c' || k[0] === 's') delete state.docMap[k]; }
      renderResults();
    };
  }
  let pg = $('#res-pager');
  if (pg && list) pg.innerHTML = '';
  const more = $('#res-more');
  if (more) {
    const left = Math.max(0, rows.length - slice.length - pulled);
    if (left > 0) {
      more.style.display = 'inline-block';
      more.textContent = 'عرض المزيد (باقي ' + left.toLocaleString('en-US') + ')';
      more.onclick = () => { state.page += 1; renderResults(); };
    } else {
      more.style.display = 'none';
      more.onclick = null;
    }
  }
  endLoad();
  clearHint();
  window.__searchIdle = Date.now();   // البحث خلص رسمه — حساب العائلات يقدر يبدأ
  if (!document.body.classList.contains('home')) renderTypeBar(state.q, 'theses');
  // بعد كل التعديلات المتأخرة على القائمة: نكتب العدّاد من الواقع، ثم نعيده مرة تانية بعد إطار
  syncShown();
  requestAnimationFrame(() => { if (rseq === state.rseq) syncShown(); });
  watchResList();
}

function renderHomeZero() {
  endLoad();
  const rc = $('#res-count');
  if (rc) rc.innerHTML = '0 نتيجة لـ <span class="q">«' + esc(state.q.trim()) + '»</span>';
  const rt = $('#res-time'); if (rt) rt.textContent = '';
  const fl = $('#filters'); if (fl) fl.innerHTML = '';
  const rl = $('#res-list');
  if (rl) rl.innerHTML = '<div class="res-empty"><strong>لا توجد نتائج مطابقة</strong><span>لا يوجد سجل يحتوي كل كلمات «' + esc(state.q.trim()) + '».</span></div>';
  showZeroHint(state.q, null);
}

function renderLoadFail() {
  releaseLoad();
  $('#res-count').textContent = '';
  $('#res-list').innerHTML = '<li class="res-empty"><strong>تعذّر تحميل نتائج البحث</strong>'
    + '<span>الطلب ما وصلش كامل — دي مش «صفر نتائج»، دي مشكلة تحميل. جرّب تاني.</span>'
    + '<div><a class="es-btn primary" href="" onclick="location.reload();return false;">إعادة المحاولة</a></div></li>';
}

function renderEmpty() {
  endLoad();
  const rsBox = document.getElementById('results');
  if (rsBox) { rsBox.hidden = false; setTimeout(function(){ if (rsBox.hidden) rsBox.hidden = false; }, 500); }
  const onHome = /(^\/|index\.html)$/.test(location.pathname);
  showZeroHint(state.q, onHome ? null : 'theses');
  $('#res-list').innerHTML = '<li class="res-empty"><strong>لا توجد نتائج مطابقة</strong>'
    + '<span>لا يوجد سجل يحتوي «' + esc(state.q) + '» في الرسائل العلمية.</span>'
    + '<div><a class="es-btn primary" href="theses.html">إزالة الفلتر وعرض الكل</a></div></li>';
  $('#res-count').innerHTML = '0 نتيجة لـ <span class="q">«' + esc(state.q) + '»</span>';
  $('#res-time').textContent = '';
  $('#filters').innerHTML = '';
  const m0 = $('#res-more'); if (m0) m0.style.display = 'none';
}

function syncURL() {
  const p = new URLSearchParams();
  if (state.q.trim()) p.set('q', state.q.trim());
  if (state.lang) p.set('lang', state.lang);
  if (state.deg) p.set('deg', state.deg);
  if (state.topic) p.set('topic', state.topic);
  if (state.sort !== 'rand') p.set('sort', state.sort);
  if (state.mode === 'any') p.set('mode', 'any');
  const qs = p.toString();
  history.replaceState(null, '', qs ? location.pathname + '?' + qs : location.pathname);
}

document.addEventListener('site-ready', () => { const n = +(window.SITE && window.SITE.limits && window.SITE.limits.cards_per_page || 0); if (n > 0 && n !== state.per) { state.per = n; state.page = 1; } });

function boot() {
  const input = $('#q');
  const form = $('#search-form');
  const box = input.closest('.searchbox') || form;
  const params = new URLSearchParams(location.search);
  const rl = $('#res-list');
  if (rl && !params.get('q')) {
    const cards = Array.from(rl.children);
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    rl.replaceChildren(...cards.slice(0, 20));
  }
  window.__DEFAULT_CARDS = $('#res-list').innerHTML;
  window.__DEFAULT_TITLE = (($('#res-title') || {}).textContent || '').trim();
  window.__DEFAULT_SUB = (($('#res-sub') || {}).textContent || '').trim();
  let timer = null;
  const kick = (delay, strict) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      state.strict = !!strict; state.relax = '';
      box.classList.toggle('has-value', !!input.value);
      state.mode = 'all';
      const rt = $('#res-title'), rs = $('#res-sub');
      if (rt && input.value.trim()) rt.textContent = 'نتائج البحث';
      if (rs && input.value.trim()) rs.textContent = 'مرتبة حسب الصلة، وتقدر تفلتر بالجامعة والسنة والتخصص واللغة.';
      await runSearch(input.value);
      syncURL();
    }, delay);
  };
  // مفيش بحث حي: الكتابة بتظهر بس زرار المسح، والبحث بيبدأ بـ«ابحث الآن» أو Enter.
  // لكن تفريغ الخانة (زر × الأصلي في type=search أو حذف النص) يعيد الصفحة
  // لحالتها الأولى ويمسح q من الرابط — مش يفرّغ الخانة ويسيب النتائج مكانها.
  input.addEventListener('input', () => {
    box.classList.toggle('has-value', !!input.value);
    if (!document.body.classList.contains('home')) return;
    if (!input.value.trim()) kick(0);
  });
  input.addEventListener('search', () => {
    box.classList.toggle('has-value', !!input.value);
    if (!input.value.trim()) kick(0);
  });
  form.addEventListener('submit', e => { e.preventDefault(); kick(0, false); });
  const clear = $('#clear');
  if (clear) clear.addEventListener('click', () => { input.value = ''; kick(0); input.focus(); });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement !== input) { e.preventDefault(); input.focus(); }
    if (e.key === 'Escape' && document.activeElement === input) { input.value = ''; kick(0); }
  });
  // نفس الاستعلام + مرشّحون محمّلون ⇒ إعادة رسم فورية بدون أي تنزيل
  const softFilter = () => {
    const q = input.value.trim();
    if (!q) return;
    if (state.cand && state.cand.length && state.q === q) {
      state.page = 1;
      state.t0 = performance.now();
      buildFacets();
      renderResults();
      return;
    }
    kick(0, false);
  };
  $('#filters').addEventListener('click', e => {
    const l = e.target.closest('[data-lang]');
    if (!l) return;
    state.lang = l.getAttribute('data-lang');
    state.page = 1;
    softFilter();
  });
  $('#filters').addEventListener('change', e => {
    if (e.target.id === 'f-deg') state.deg = e.target.value;
    if (e.target.id === 'f-topic') state.topic = e.target.value;
    if (e.target.id === 'f-uni') state.uni = e.target.value;
    if (e.target.id === 'f-year') state.year = e.target.value;
    if (e.target.id === 'f-sort') state.sort = e.target.value;
    state.page = 1;
    // تغيير الفلتر ما بيعيدش البحث: المرشّحون في الرام، فبنعيد الرسم بس
    softFilter();
  });

  document.addEventListener('click', e => {
    const a = e.target.closest('#res-pager [data-page]');
    if (!a) return;
    e.preventDefault();
    state.page = Number(a.getAttribute('data-page')) || 1;
    renderResults().then(() => {
      syncURL();
      const sec = $('#results');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // المانيفست الصح فيه keys وsplit. النسخة المضغوطة على موقع البيانات كانت ٦٨ بايت بس
  // (من غير split) فكل كلمة عربية بتبدأ بـ«ال» كانت بتدور في الشظية الغلط وترجع صفر نتائج.
  // مانيفست مش متاح أو الشظايا مش مطابقة: منسيبش الشاشة فاضية — بنعرض كروت من شظايا docs مباشرة

  const manifestOk = m => !!(m && m.docShards && Array.isArray(m.keys) && m.keys.length && Array.isArray(m.split));
  MANIFEST_READY = (async () => {
    let m = await loadJSON('search/manifest.json');
    if (m && !manifestOk(m)) m = null;
    // أثناء النشر المانيفست بيرجع 404/503 لحظي: محاولة تانية قبل ما نستسلم
    if (!m) { await new Promise(r => setTimeout(r, 1200)); m = await loadJSON('search/manifest.json', 'r' + Date.now()); if (m && !manifestOk(m)) m = null; }
    // لسه ناقص: نجيب الملف العادي (من غير .gz) قبل ما نعلن الفشل
    if (!m) { const p = await loadJSONPlain('search/manifest.json', Date.now()); if (manifestOk(p)) m = p; }
    return m;
  })().then(m => {
    state.manifest = m;
    const q0 = params.get('q') || '';
    // الكلمة تظهر في الحقل فورًا مهما حصل — ممنوع الرابط يقول q والبحث فاضي
    if (q0 && input) { input.value = q0; box.classList.add('has-value'); }
    if (!m) {
      // فهرس مش متاح: منسيبش الشاشة فاضية — الكروت تشتغل من شظايا docs
      docsFallback();
      return;
    }
    state.split = m.split || [];
    state.docShards = m.docShards || 512;
    state.cards = !!(m.cards && m.cards.shards);
    state.cardsPer = (m.cards && m.cards.per) || 64;
    if (q0) {
      state.lang = params.get('lang') || '';
      state.deg = params.get('deg') || '';
      state.topic = params.get('topic') || '';
      state.uni = params.get('uni') || '';
      state.year = params.get('year') || '';
      state.page = Math.max(1, Number(params.get('page') || 1) || 1);
      state.sort = ['new', 'old', 'rel'].includes(params.get('sort')) ? params.get('sort') : 'rand';
      state.mode = params.get('mode') === 'any' ? 'any' : 'all';
      input.value = q0;
      box.classList.add('has-value');
      const rt0 = $('#res-title'), rs0 = $('#res-sub');
      if (rt0) rt0.textContent = 'نتائج البحث';
      if (rs0) rs0.textContent = 'مرتبة حسب الصلة، وتقدر تفلتر بالجامعة والسنة والتخصص واللغة.';
      runSearch(q0).then(syncURL);
    } else if (window.innerWidth > 720) {
      input.focus({ preventScroll: true });
    }
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
