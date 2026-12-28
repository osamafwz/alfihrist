// عدّ نتائج كلمة بحث في العائلات التانية — بيشتغل وقت الصفر بس.
import { tokenize, norm, shardFile, variants, keyFor, bookGroupKey } from './text.js?v=20261228b4';
import { loadJSON, cancelLowQueue } from './gz.js?v=20261228b4';
import { thesisCard, bookCard, articleCard, patentCard, magCard, abstractNote, highlight } from './rcard.js?v=20261228b4';
import { abstractOf } from './artdata.js';

const FAM = [
  { key: 'books', url: 'books.html', title: 'الكتب', base: 'data/books/ix/', splitUrl: 'data/books/ix/manifest.json', kind: 'arr', forms: ['كتاب واحد', 'كتابان', 'كتب', 'كتاب'] },
  { key: 'theses', url: 'theses.html', title: 'الرسائل العلمية', base: 'search/idx/', splitUrl: 'search/manifest.json', kind: 'dict', forms: ['رسالة علمية واحدة', 'رسالتان علميتان', 'رسائل علمية', 'رسالة علمية'] },
  { key: 'articles', url: 'articles.html', title: 'المقالات العلمية', base: 'data/art/ix/', splitUrl: 'data/art/ix/manifest.json', kind: 'arr', forms: ['مقال واحد', 'مقالان', 'مقالات', 'مقال'] },
  { key: 'magazines', url: 'magazines.html', title: 'المجلات العلمية', base: null, kind: 'mag', forms: ['مجلة واحدة', 'مجلتان', 'مجلات', 'مجلة'] },
  { key: 'patents', url: 'patents.html', title: 'براءات الاختراع', base: 'data/patents/ix/', splitUrl: 'data/patents/manifest.json', kind: 'arr', forms: ['براءة واحدة', 'براءتان', 'براءات', 'براءة'] },
];

let journalsP = null;

function shardKeyOf(tok) {
  return shardFile([...tok].slice(0, 2).join(''));
}

const WORKS_V = '20261227workmaps';
const SPLITS = new Map();
async function splitFor(url) {
  if (SPLITS.has(url)) return SPLITS.get(url);
  let sp = [];
  try {
    const m = await loadJSON(url);
    sp = (m && Array.isArray(m.split)) ? m.split : [];
    // الأطول أولًا: keyFor بيرجّع أول قاعدة بتطابق، وsplit المقالات مرتّب بالأقصر أولًا
    // (زي ["مص",3] قبل ["مصر",4]) فكان «مصرية» بتتقرا بمفتاح ٣ حروف وترجع صفر.
    sp = sp.slice().sort((a, b) => String(b[0]).length - String(a[0]).length);
  } catch (e) { sp = []; }
  SPLITS.set(url, sp);
  return sp;
}

// اتحاد postings لكل بدائل التوكن (ال، وال، بال… + اللواحق)، كل بديل من شظيته
const WORKID = new Map();  // ref -> رقم العمل (من الـposting نفسه، مفيش طلبات work)

async function postingsUnion(f, split, tok, relax) {
  // كلمات وقف وحدها لا تُطلب شظيتها الضخمة أبدًا (حزمة ٢)
  if (['ال','وال','بال','كال','فال','لل'].includes(tok)) return new Map();
  // ref -> أعلى وزن حقل ظهرت فيه الكلمة (عنوان 8، مؤلف 3، غيرهما 2/1).
  // الوزن جوه الـposting نفسه، فتصنيف الطبقة عالمي من الفهرس قبل تحميل أي كارت.
  const set = new Map();
  let vars = variants(tok);
  // كتب/مقالات: بحث معرّف بـ«ال» يعني الصورة المعرّفة نفسها فقط. الفهرس
  // بيضيف الصورة المجردة لكل كلمة، فـpostings المجردة مجموعة فوقية تضم
  // «نحو» بمعنى باتجاه في بحث «النحو» وتضخّم العدد عشرة أضعاف (كتب النحو
  // 6,525 بدل ~866). تخطي شظية «ال» الضخمة وفّر التحميل لكنه غيّر معنى
  // المطابقة، فالحل تحميلها بمهلة أوسع وكاش (gz.js) لا توسيع المطابقة.
  // البحث المجرد نفسه («نحو») يفضل على postings المجردة كما هو.
  if (vars.length > 1 && tok.startsWith('ال') && /data\/(books|art)\//.test(f.base || '')) vars = [tok];
  for (const v of vars) {
    const k = keyFor(v, split);
    const d = await loadJSON(f.base + shardFile(k) + '.json');
    // شظية فشلت ≠ صفر نتائج: الصفر الكاذب كان يتكاش ويخفي القسم كله
    // في البحث التالي. الفشل مجهول يُعاد، لا عدد.
    if (!d) throw new Error('index shard failed: ' + f.base + shardFile(k));
    let post = d[v];
    if (!post && relax) {
      const parts = [];
      for (const kk in d) if (kk.startsWith(v)) parts.push(d[kk]);
      if (parts.length) post = [].concat(...parts);
    }
    if (!post) continue;
    if (Array.isArray(post)) { for (const p of post) { const ref = p[0] + ':' + p[1]; const w = (p[2] || 0) & 15; if (w > (set.get(ref) || 0)) set.set(ref, w); if (p.length > 3 && p[3] >= 0) WORKID.set(ref, p[3]); } }
    else { for (const kk of Object.keys(post)) { if (!/^\d+$/.test(kk)) continue; const m = post[kk] || 0; const w = (m & 1) ? 8 : ((m & 2) ? 3 : 1); if (w > (set.get(kk) || 0)) set.set(kk, w); } }
    // مفاتيح '#' (العدد) و'p' (شظايا _ov) في قاموس الرسائل مش سجلات:
    // حسابها كان بيصنع رسالتين وهميتين في أي عبارة مخففة بلا رسائل حقيقية،
    // فيفضل «جارٍ تحميل الرسائل» معلّقًا على كروت لن تأتي أبدًا.
  }
  return set;
}

async function refsFam(f, toks, relax) {
  const split = await splitFor(f.splitUrl);
  const sets = [];
  for (const t of toks) {
    const st = await postingsUnion(f, split, t, relax);
    if (!st.size) return [];
    sets.push(st);
  }
  sets.sort((a, b) => a.size - b.size);
  let res = new Set(sets[0].keys());
  for (let i = 1; i < sets.length; i++) {
    res = new Set([...res].filter(x => sets[i].has(x)));
    if (!res.size) return [];
  }
  return [...res];
}

// سلم المطابقة نفسه اللي في الصفحات: كلمة كاملة → بادئة كلمة → أي كلمة
async function refsLadder(f, toks) {
  // مطابقة تامة: كل كلمات البحث بس — مفيش بادئة ولا «أي كلمة» ولا توسيع
  return refsFam(f, toks, false);
}

async function countFam(f, toks) {
  return (await refsLadder(f, toks)).length;
}

// الرئيسية: مطابقة تامة ١٠٠٪ — كل كلمة لازم تكون في السجل
const isHome = () => document.body.classList.contains('home') || !!document.getElementById('picks');

function rowText(r) {
  const parts = [];
  const push = v => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) { v.forEach(push); return; }
    if (typeof v === 'object') { Object.keys(v).forEach(k => push(v[k])); return; }
    const s = String(v);
    if (s.trim()) parts.push(s);
  };
  push(r);
  return norm(parts.join(' '));
}

// الحقول اللي بتظهر فعلًا في الكارت — التحقق بيتم عليها عشان المطابقة تبان بالعين
const DISPLAY_FIELDS = {
  theses: r => [r[0], r[1], r[2], r[3], r[4], r[6], r[9], r[10]],
  books: r => [r[1], r[2], r[3], r[4], r[5], r[6], String(r[8] || '').split(';')[0], r[12]],
  articles: r => [r[1], r[2], r[3], r[5], r[6], r[7], r[8], r[9]],
  patents: r => [r[1], r[2], r[3], r[4], r[6], r[7], String(r[9] || '').split(';')[0], r[13]]
};

function visibleHit(fam, r, toks) {
  const pick = DISPLAY_FIELDS[fam];
  const txt = pick && Array.isArray(r) ? norm(pick(r).filter(Boolean).join(' ')) : rowText(r);
  return toks.every(t => variants(t).some(v => { const n = norm(v); return n && txt.indexOf(n) >= 0; }));
}

// التحقق الكامل: كل كلمة في السجل كله — بما فيه الملخص
function fullHit(fam, r, toks, absText) {
  if (visibleHit(fam, r, toks)) return true;
  if (!absText) return false;
  const txt = norm(absText);
  return toks.every(t => variants(t).some(v => { const n = norm(v); return n && txt.indexOf(n) >= 0; }));
}


// تنظيف العنوان عند العرض: بيانات خام من المصادر ([id] --- مؤلف، None،
// شرطات سفلية، رموز/إيموجي) لا تصل للزائر. التنظيف للعرض ومفتاح التجميع
// فقط، والسجل الأصلي كما هو.
function cleanTitle(v) {
  let t = String(v == null ? '' : v);
  t = t.replace(/&(?:amp|quot|apos|lt|gt|nbsp);/gi, ' ');
  t = t.replace(/\[[^\]]*\]\s*-{2,}.*$/, ' ');
  t = t.replace(/\s-{2,}\s.*$/, ' ');
  t = t.replace(/_/g, ' ');
  t = t.replace(/\b(?:none|null|undefined|nan)\b/gi, ' ');
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, ' ');
  t = t.replace(/\s*[-–—]{2,}\s*/g, ' — ');
  return t.replace(/\s+/g, ' ').replace(/^[\s\-–—:،,.;]+|[\s\-–—:،,.;]+$/g, '').trim();
}
const TITLE_OF = { books: r => r[1], articles: r => r[1], patents: r => r[1], theses: r => r[0], magazines: r => r[0] };
// انتماء المؤلف (بعد شرطة/فاصلة منقوطة: «فلان – معلم خبير بوزارة…») ليس
// مؤلفًا: مطابقته تنزل لطبقة الحقول الأخرى الأخيرة، لا طبقة المؤلف.
// المقطع الأول يبقى مؤلفًا حتى لو جهة رسمية («وزارة التربية والتعليم»).
const AFFIL_RE = /وزاره|جامعه|كليه|معهد|مدرسه|قسم|اداره|مديريه|باحث|استاذ|معلم|خبير|مستشفي|مركز|هيئه|مؤسسه|شركه|department|university|faculty|ministry|school|institute|hospital/i;
function splitAuthorAffil(v) {
  const parts = String(v == null ? '' : v).split(/\s[-–—]\s|;|\n/).map(p => p.trim()).filter(Boolean);
  if (parts.length < 2) return { author: parts, affil: [] };
  const author = [parts[0]], affil = [];
  for (const p of parts.slice(1)) (AFFIL_RE.test(norm(p)) ? affil : author).push(p);
  return { author, affil };
}
// درجة العبارة في العنوان: العبارة الكاملة متجاورة أولًا، ثم الكلمات كلها
// في نافذة ضيقة، ثم المتفرقة. تخفف الإيجابيات المعنوية (المقدمة/الحديث).
function phraseScore(fam, r, toks) {
  if (!toks || toks.length < 2 || !Array.isArray(r)) return 0;
  const title = cleanTitle((TITLE_OF[fam] || (x => x[1]))(r));
  const words = tokenize(title);
  if (!words.length) return 0;
  const matchAt = (w, t) => t.startsWith('ال') && variants(t).length > 1
    ? (w === t || variants(w).includes(t))
    : variants(t).some(v => w === v || variants(w).includes(v));
  for (let i = 0; i + toks.length <= words.length; i++) {
    if (toks.every((t, j) => matchAt(words[i + j], t))) return 100 - i * 5 - Math.min(20, words.length);
  }
  const pos = toks.map(t => words.findIndex(w => matchAt(w, t)));
  if (pos.some(p => p < 0)) return 0;
  const span = Math.max(...pos) - Math.min(...pos) + 1;
  return span <= toks.length + 2 ? 50 - span : Math.max(0, 20 - span);
}

// قانون أسامة: كلمة البحث لازم تطابق فعليًا في أي حقل مفهرس، وإلا القسم
// يختفي تمامًا ولا يُملأ بكروت بديلة. الفهرس مرشّح فقط، مش حكم نهائي:
// فهرس المقالات مبني على 627,150 سجلًا بينما السجلات 697,132، فمراجع
// postings انزاحت ووزن «عنوان» بقى يشير لسجلات لا علاقة لها بالكلمة.
// الحقول هنا هي المفهرسة فعلًا في أدوات البناء لكل قسم.
const INDEXED_FIELDS = {
  books: r => { const a = splitAuthorAffil(r[2]); return { title: [cleanTitle(r[1])], author: a.author, other: [r[8], ...a.affil] }; },
  articles: r => { const a = splitAuthorAffil(r[2]); return { title: [cleanTitle(r[1])], author: a.author, other: a.affil }; },
  patents: r => { const a = splitAuthorAffil(r[2]); return { title: [cleanTitle(r[1])], author: a.author, other: [r[3], r[8], ...a.affil] }; },
  theses: r => { const a = splitAuthorAffil(r[1]); return { title: [cleanTitle(r[0])], author: a.author, other: [r[8], r[9], r[6], r[2], r[3], ...a.affil] }; },
  magazines: r => ({ title: [cleanTitle(r[0])], author: [], other: [] })
};
function fieldTokenSet(texts) {
  const out = new Set();
  for (const text of texts || []) {
    for (const w of tokenize(text || '')) for (const v of variants(w)) out.add(v);
  }
  return out;
}
function tokenInSet(tok, set) {
  // بحث معرّف بـ«ال» لا تطابقه الصورة المجردة في السجل: «نحو» باتجاه
  // لا تحقق بحث «النحو» لا في كارت ولا في حصاد شظية. المجموعة فيها
  // بدائل كلمات الحقل، فالمعرّفة الحقيقية موجودة بنفسها فيها.
  if (tok.startsWith('ال') && variants(tok).length > 1) return set.has(tok);
  return variants(tok).some(v => set.has(v));
}
// 0 عنوان أساسي، 1 عنوان فرعي/مؤلف، 2 عنوان+مؤلف معًا، 3 أي حقل
// مفهرس آخر (موضوع/ملخص/انتماء/جهة) أخيرًا، -1 لا مطابقة حقيقية.
// مطابقة كلمة كاملة أو سابقة «ال/وال/بال» فقط: «شعراء» و«الشعرية» لا تطابق «الشعر».
function verifiedLayer(fam, r, toks) {
  const pick = INDEXED_FIELDS[fam];
  if (!pick || !Array.isArray(r) || !toks.length) return -1;
  const f = pick(r);
  const title = fieldTokenSet(f.title);
  const author = fieldTokenSet(f.author);
  const other = fieldTokenSet(f.other);
  if (toks.every(t => tokenInSet(t, title))) return 0;
  if (toks.every(t => tokenInSet(t, author))) return 1;
  if (toks.every(t => tokenInSet(t, title) || tokenInSet(t, author))) return 2;
  if (toks.every(t => tokenInSet(t, title) || tokenInSet(t, author) || tokenInSet(t, other))) return 3;
  return -1;
}

const ABS_CACHE = new Map();
function thesisIdOf(rec) {
  const m = String((rec && rec[7]) || '').match(/[?&]id=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}
function hashIdOf(str) { let h = 0; for (let i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) % 100003; } return h % 256; }
async function thesisAbs(rec) {
  const id = thesisIdOf(rec);
  if (!id) return '';
  const sh = hashIdOf(id);
  if (!ABS_CACHE.has(sh)) {
    let j = null;
    try { j = await loadJSON('data/abs/' + sh + '.json'); } catch (e) { j = null; }
    ABS_CACHE.set(sh, j || {});
  }
  const j = ABS_CACHE.get(sh);
  return (j && j[id]) || '';
}
const REC_CACHE = new Map();
async function thesisFull(rec) {
  const id = thesisIdOf(rec);
  if (!id) return null;
  const sh = hashIdOf(id);
  if (!REC_CACHE.has(sh)) {
    let j = null;
    try { j = await loadJSON('data/rec/' + sh + '.json'); } catch (e) { j = null; }
    REC_CACHE.set(sh, j || {});
  }
  const j = REC_CACHE.get(sh);
  return (j && j[id]) || null;
}

async function famAbs(fam, r) {
  if (fam === 'patents') return r[8] || '';
  if (fam === 'articles') { try { return await abstractOf(r[0]); } catch (e) { return ''; } }
  return '';
}

// يقبل السجل لو كل الكلمات موجودة فيه، ولو الكلمة مش ظاهرة في الكارت يضيف مقتطف من الملخص
// نص الحقل اللي جه منه التطابق، عشان الكلمة تبان في مقتطف
function extraTexts(fam, r) {
  const shown = new Set((DISPLAY_FIELDS[fam] ? DISPLAY_FIELDS[fam](r) : []).map(v => String(v || '')));
  const out = [];
  const push = v => {
    const s = String(v == null ? '' : v).trim();
    if (s && !shown.has(s)) out.push(s);
  };
  if (Array.isArray(r)) r.forEach(push); else if (r && typeof r === 'object') Object.keys(r).forEach(k => push(r[k]));
  return out;
}

async function noteFor(fam, r, toks) {
  // نصوص السجل نفسه (عنوان/مؤلف/موضوع/ملخص...) — كانت فاضية فالدالة كانت بترجع ok:false دايمًا
  const texts = (Array.isArray(r) ? r : []).filter(x => typeof x === 'string' && x.length > 12);
  const missing = toks.filter(t => {
    const tt = norm(t);
    return tt && !texts.some(x => norm(x).indexOf(tt) >= 0) && !visibleHit(fam, r, [t]);
  });
  if (!missing.length) return { ok: visibleHit(fam, r, toks), note: '' };
  for (const txt of texts) {
    if (fullHit(fam, r, toks, txt) || missing.every(t => norm(txt).indexOf(norm(t)) >= 0)) {
      return { ok: true, note: abstractNote(txt, toks) };
    }
  }
  return { ok: false, note: '' };
}

// بيرجّع الكروت القابلة للعرض + عددها الحقيقي (الرقم اللي هيظهر في الزرار)
async function enrich(fam, recs, toks, limit) {
  // الفهرس مرشّح فقط: لا كارت يظهر إلا بمطابقة حقيقية في حقل مفهرس،
  // وطبقته من حقول السجل نفسه لا من وزن posting قد يكون منزاحًا.
  const out = [];
  let count = 0;
  for (const r of recs) {
    const layer = verifiedLayer(fam, r, toks);
    if (layer < 0) continue;
    count++;
    if (out.length >= (limit || 24)) continue;
    let note = '';
    if (!visibleHit(fam, r, toks)) {
      const res = await noteFor(fam, r, toks);
      note = res.note || '';
    }
    out.push({ k: fam, r: r, note: note, layer: layer, phrase: phraseScore(fam, r, toks) });
  }
  return { items: out, count: count };
}

// الرسائل: الفهرس بتاعها هو المرجع (كل الكلمات في السجل)، والمقتطف بيتضاف لو النص متاح
async function enrichTheses(rows, toks, limit) {
  // بالتوازي لا سجلًا سجلًا: التحقق المتسلسل من الملخص/السجل الكامل
  // (شظايا ~١٫٣ ميجا) كان ياخد ثواني لكل رسالة ويحجز طابور الطلبات
  // عن كروت الكتب/المقالات. الترتيب والحد كما هما.
  const cap3 = p => Promise.race([p, new Promise(res => setTimeout(() => res(null), 3000))]);
  const checked = await Promise.all((rows || []).map(async x => {
    const r = x && x.r;
    if (!r) return null;
    let layer = verifiedLayer('theses', r, toks);
    if (layer < 0) {
      // حقول مفهرسة مش على الكارت (مشرف/عنوان إنجليزي/ملخص): نتحقق منها
      // قبل الرفض، ولا نعرض نتيجة بلا مطابقة في أي حقل مفهرس.
      const [abs, full] = await Promise.all([
        cap3(thesisAbs(r)).catch(() => null),
        cap3(thesisFull(r)).catch(() => null)
      ]);
      const extra = [];
      if (abs) extra.push(abs);
      if (full && typeof full === 'object') {
        for (const v of Object.values(full)) {
          if (typeof v === 'string') extra.push(v);
          else if (Array.isArray(v)) extra.push(v.filter(y => typeof y === 'string').join(' '));
        }
      }
      const set = fieldTokenSet(extra);
      if (toks.every(t => tokenInSet(t, set))) layer = 3; // ملخص/سجل كامل: طبقة أخيرة
      else return null;
    }
    let note = '';
    if (!visibleHit('theses', r, toks)) {
      const res = await noteFor('theses', r, toks);
      note = res.note || '';
    }
    return { k: 'theses', r: r, note: note, layer: layer, phrase: phraseScore('theses', r, toks) };
  }));
  return checked.filter(Boolean).slice(0, limit || 24);
}

// كتب: العدد الفوري = النسخ من الـpostings نفسها بلا أي طلب زيادة،
// وتنقيح «الأعمال» بخرائط الأعمال (٢٥٦ طلبًا) في الخلفية بأولوية منخفضة
// بعد ظهور الكروت — قياس حي: المضيف ~٢.٤ طلب/ثانية فالخرائط ~١٠٦ ثوانٍ
// وكانت تخنق شظايا الكروت وتعلّق أول بلوك فوق الدقيقة.
const worksRefineInFlight = new Map();
function refineBooksWorks(refs, q) {
  const key = String(q || '');
  if (!key || worksRefineInFlight.has(key)) return;
  const job = (async () => {
    // تنقيح الأعمال أخيرًا فعلًا: ينتظر ظهور الكروت، ويموت لو البحث اتغير
    await new Promise(r => setTimeout(r, 15000));
    const inp = document.getElementById('q');
    if (inp && inp.value.trim() !== key) return;
    const wr = await worksFromRefs(refs);
    if (wr.complete && wr.works) {
      document.dispatchEvent(new CustomEvent('books-works', { detail: { q: key, works: wr.works } }));
    }
  })().catch(() => {});
  worksRefineInFlight.set(key, job);
  job.finally(() => worksRefineInFlight.delete(key));
}
async function booksCounts(f, toks, q) {
  const refs = await refsLadder(f, toks);
  if (!refs.length) return { n: 0, copies: 0 };
  refineBooksWorks(refs, q);
  return { n: refs.length, copies: refs.length };
}

async function magazineHits(toks, limit) {
  if (!journalsP) journalsP = loadJSON('data/art/journals.json');
  const list = await journalsP;
  if (!Array.isArray(list)) { journalsP = null; return []; }
  const hits = [];
  for (const row of list) {
    if (verifiedLayer('magazines', row, toks) === 0) {
      hits.push(row);
      if (limit && hits.length >= limit) break;
    }
  }
  return hits;
}

async function countMagazines(toks) {
  return (await magazineHits(toks)).length;
}

export async function countsFor(q, exclude) {
  const toks = [...new Set(tokenize(q))].filter(Boolean);
  if (!toks.length) return [];
  const out = [];
  await Promise.all(FAM.map(async f => {
    if (f.key === exclude) return;
    let n = 0;
    try {
      if (f.kind === 'mag') n = await countMagazines(toks);
      else if (f.key === 'books') { n = (await booksCounts(f, toks, q)).n; }
      else n = await countFam(f, toks);
    } catch (e) { n = 0; }
    if (n > 0) out.push({ ...f, n });
  }));
  return out.sort((a, b) => b.n - a.n);
}

export function phrase(n, forms) {
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  const w = n >= 3 && n <= 10 ? forms[2] : forms[3];
  return n.toLocaleString('en-US') + ' ' + w;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let savedHint = null;

function slot() {
  const inHero = document.querySelector('.hero .search-hint');
  if (inHero) return inHero;
  let el = document.getElementById('xfam-hint');
  if (el) return el;
  const top = document.querySelector('.result-top');
  if (!top || !top.parentElement) return null;
  el = document.createElement('p');
  el.id = 'xfam-hint';
  el.className = 'search-hint';
  top.insertAdjacentElement('afterend', el);
  return el;
}

export function clearHint() {
  const el = slot();
  if (el && savedHint !== null) {
    el.innerHTML = savedHint;
    el.classList.remove('xfam-hint');
    savedHint = null;
  }
}

// q: كلمة البحث، exclude: العائلة الحالية (أو null للرئيسية)
export async function showZeroHint(q, exclude) {
  const el = slot();
  if (!el) return;
  const query = String(q || '').trim();
  if (!query) { clearHint(); return; }
  if (savedHint === null) savedHint = el.innerHTML;
  const rows = await countsFor(query, exclude);
  const parts = rows.map(r => '<a href="' + r.url + '?q=' + encodeURIComponent(query) + '">' + phrase(r.n, r.forms) + '</a>');
  el.classList.add('xfam-hint');
  el.innerHTML = parts.length
    ? 'لا توجد نتائج هنا، لكن توجد ' + parts.join(' · ')
    : 'لا توجد نتائج في الفهرست. جرّب كلمات أقل.';
}

function crossEl() {
  let el = document.getElementById('xfam-cross');
  if (el) return el;
  const top = document.querySelector('.result-top');
  if (!top) return null;
  el = document.createElement('p');
  el.id = 'xfam-cross';
  el.className = 'xfam-cross';
  el.hidden = true;
  top.insertAdjacentElement('afterend', el);
  return el;
}

export async function showCrossLine(q) {
  const el = crossEl();
  if (!el) return;
  const query = String(q || '').trim();
  if (!query) { el.hidden = true; el.innerHTML = ''; return; }
  const rows = await countsFor(query, 'theses');
  if (!rows.length) { el.hidden = true; el.innerHTML = ''; return; }
  el.innerHTML = 'وفيه كمان ' + rows.map(r =>
    '<a href="' + r.url + '?q=' + encodeURIComponent(query) + '">' + phrase(r.n, r.forms) + '</a>').join(' · ');
  el.hidden = false;
}

// ---------- مجموعات الرئيسية ----------
const GROUPS = [
  { key: 'books', title: 'الكتب', url: 'books.html', base: 'data/books/ix/', meta: 'data/books/meta/', splitUrl: 'data/books/ix/manifest.json', kind: 'arr',
    link: r => 'book.html?id=' + encodeURIComponent(r[0]), titleOf: r => r[1], subOf: r => r[2] || '' },
  { key: 'articles', title: 'المقالات العلمية', url: 'articles.html', base: 'data/art/ix/', meta: 'data/art/meta/', splitUrl: 'data/art/ix/manifest.json', kind: 'arr',
    link: r => 'article.html?doi=' + encodeURIComponent(r[0]), titleOf: r => r[1], subOf: r => (r[3] || '') },
  { key: 'patents', title: 'البراءات', url: 'patents.html', base: 'data/patents/ix/', meta: 'data/patents/meta/', splitUrl: 'data/patents/manifest.json', kind: 'arr',
    link: r => 'patent.html?id=' + encodeURIComponent(r[0]), titleOf: r => r[1], subOf: r => (r[3] || '') },
];

// طبقة النتيجة من أوزان حقول كل كلمات البحث: كل الكلمات في العنوان الأساسي (8)
// أولًا، ثم كلها في العنوان الفرعي/المؤلف (3)، ثم الباقي. قاعدة عامة لأي بحث.
function mlLayerForWeights(weights) {
  if (weights.length && weights.every(w => w >= 8)) return 0;
  if (weights.length && weights.every(w => w === 3)) return 1;
  if (weights.length && weights.every(w => w >= 3)) return 2; // عنوان+مؤلف
  return 3; // موضوع/ملخص/انتماء/جهة: أخيرًا
}

async function refsClassified(base, toks, split) {
  // نفس منطق العدّ بالضبط: اتحاد بدائل كل كلمة (ال/وال/بال + اللواحق)،
  // مع الاحتفاظ بوزن حقل كل كلمة عشان الطبقة تتحسب من الفهرس كله،
  // مش من عينة الكروت اللي اتحمّلت.
  const sets = [];
  for (const t of toks) {
    const st = await postingsUnion({ base }, split || [], t, false);
    if (!st.size) return [];
    sets.push(st);
  }
  const order = [...sets].sort((a, b) => a.size - b.size);
  let cur = new Set(order[0].keys());
  for (let i = 1; i < order.length; i++) {
    cur = new Set([...cur].filter(x => order[i].has(x)));
    if (!cur.size) break;
  }
  return [...cur]
    .map(ref => ({ ref, layer: mlLayerForWeights(sets.map(st => st.get(ref) || 0)) }))
    .sort((a, b) => a.layer - b.layer);
}

async function refsArr(base, toks, split) {
  return (await refsClassified(base, toks, split)).map(x => x.ref);
}

async function titlesFor(fam, refs, limit) {
  const want = refs.slice(0, limit || 3);
  const out = [];
  // بالتوازي على دفعات: التحميل المتسلسل كان بيأخّر سرد الرئيسية على الكلمات الشائعة
  for (let i = 0; i < want.length; i += 12) {
    const chunk = want.slice(i, i + 12);
    const got = await Promise.all(chunk.map(async ref => {
      const [s, idx] = ref.split(':');
      try {
        const rows = await loadJSON(fam.meta + s + '.json');
        return rows && rows[parseInt(idx, 10)];
      } catch (e) { return null; }
    }));
    got.forEach(r => { if (r) out.push(r); });
  }
  return out;
}

function groupsEl() {
  let el = document.getElementById('xgroups');
  if (el) return el;
  const sec = document.querySelector('.results-section');
  if (!sec) return null;
  el = document.createElement('section');
  el.id = 'xgroups';
  el.className = 'section xgroups';
  sec.insertAdjacentElement('afterend', el);
  return el;
}

export async function renderGroups(q) {
  // أمر المولى ٢٧ ديسمبر: البحث العام على الرئيسية يعرض نتائج كل العائلات (يلغي قاعدة ١٦ ديسمبر).
  // بنستثني بس التخطيط القديم اللي فيه #picks.
  if (document.getElementById('picks')) {
    const g0 = document.getElementById('xgroups');
    if (g0) { g0.innerHTML = ''; g0.hidden = true; }
    return;
  }
  const el = groupsEl();
  if (!el) return;
  const query = String(q || '').trim();
  const toks = [...new Set(tokenize(query))].filter(Boolean);
  if (!toks.length) { el.innerHTML = ''; el.hidden = true; return; }
  const parts = [];
  await Promise.all(GROUPS.map(async f => {
    let refs = [];
    try { refs = await refsArr(f.base, toks, await splitFor(f.splitUrl)); } catch (e) { refs = []; }
    if (!refs.length) return;
    const toksG = toks;
    const rows = (await titlesFor(f, refs, 24)).filter(r => verifiedLayer(f.key, r, toksG) >= 0);
    // قاعدة المولى (١٤ ديسمبر + ٢٧ ديسمبر): عناوين عربية فقط، وبلا ذيول لاتينية
    const ARX = /[\u0600-\u06FF]/;
    const cleanAr = v => {
      let t = String(v || '');
      t = t.replace(/\([^)]*[A-Za-z][^)]*\)/g, ' ');
      t = t.split('/').filter(seg => !/[A-Za-z]{2,}/.test(seg) || ARX.test(seg)).join(' ');
      t = t.replace(/[A-Za-z][A-Za-z0-9 .:_\-]{2,}/g, ' ');
      t = t.replace(/^(Author|By|مؤلف|المؤلف)\s*:\s*/i, ' ');
      return t.replace(/\s+/g, ' ').trim();
    };
    const arRows = rows.map(r => {
      if (!r) return null;
      const t = cleanAr(f.titleOf(r));
      if (!t || !ARX.test(t)) return null;
      return { r, t, sub: cleanAr(f.subOf(r)).slice(0, 80) };
    }).filter(Boolean).slice(0, 3);
    // عنوان إنجليزي (أغلب البراءات) ما يخفيش القسم كله: نعرض العنوان الأصلي كما هو.
    const showRows = arRows.length ? arRows : rows.filter(Boolean).slice(0, 3).map(r => ({
      r, t: String(f.titleOf(r) || '').trim(), sub: String(f.subOf(r) || '').trim().slice(0, 80)
    })).filter(x => x.t);
    if (!showRows.length) return;
    const titleLang = t => (!/[\u0600-\u06FF]/.test(t) && /[A-Za-z]{3}/.test(t)) ? ' lang="en"' : '';
    const items = showRows.map(({ r, t, sub }) => {
      const href = f.link(r);
      return '<article class="card"><div class="ctop"><h4 class="ct"><a href="' + href + '" dir="auto"' + titleLang(t) + '>' + esc(t.slice(0, 190)) + '</a></h4>'
        + '<div class="badges"><span class="b b-topic">' + esc(f.title) + '</span></div></div>'
        + '<div class="cm">' + (sub ? '<span class="a">' + esc(sub) + '</span>' : '') + '</div>'
        + '<div class="cf"><span class="cs">المصدر: <b>' + esc(f.title) + '</b></span>'
        + '<div class="ca"><a class="mb dl" href="' + href + '">افتح السجل</a></div></div></article>';
    }).join('');
    parts.push({ n: refs.length, html: '<div class="xgroup"><h3>' + f.title + ' <span>(' + refs.length.toLocaleString('en-US') + ')</span></h3>'
      + '<div class="sec cards" style="margin-top:10px">' + items + '</div>'
      + '<a class="xall" href="' + f.url + '?q=' + encodeURIComponent(query) + '">كل نتايج ' + f.title + '</a></div>', order: refs.length });
  }));
  // مجلات
  try {
    if (!journalsP) journalsP = loadJSON('data/art/journals.json');
    const list = await journalsP;
    if (Array.isArray(list)) {
      const nt = toks.map(norm);
      const hits = list.filter(r => nt.some(t => norm(r[0] || '').includes(t)));
      if (hits.length) {
        parts.push({ n: hits.length, html: '<div class="xgroup"><h3>المجلات العلمية <span>(' + hits.length.toLocaleString('en-US') + ')</span></h3><ul>'
          + hits.slice(0, 3).map(r => '<li><a href="articles.html?journal=' + encodeURIComponent(r[0]) + '">' + esc(r[0]) + '</a> <small>' + r[1] + ' مقالة</small></li>').join('')
          + '</ul><a class="xall" href="magazines.html?q=' + encodeURIComponent(query) + '">كل نتايج المجلات العلمية</a></div>', order: hits.length });
      }
    }
  } catch (e) { /* تجاهل */ }
  if (!parts.length) { el.innerHTML = ''; el.hidden = true; return; }
  parts.sort((a, b) => b.order - a.order);
  el.innerHTML = '<div class="wrap"><div class="section-head"><div><h2>نتائج في عائلات أخرى</h2>'
    + '<p>نفس الكلمة في باقي الفهرست.</p></div></div><div class="xgrid">'
    + parts.map(p => p.html).join('') + '</div></div>';
  el.hidden = false;
}

// ---------- كروت أعداد العائلات تحت خانة البحث ----------
const CARD_KEYS = ['books', 'theses', 'articles', 'magazines', 'patents'];
const ZERO_TEXT = {
  books: 'لا توجد كتب في هذا الموضوع',
  theses: 'لا توجد رسائل علمية في هذا الموضوع',
  articles: 'لا توجد مقالات علمية في هذا الموضوع',
  magazines: 'لا توجد مجلات علمية في هذا الموضوع'
};

const countsAllInFlight = new Map();
export function countsAll(q) {
  const key = String(q || '').trim();
  // عدّ واحد جارٍ لكل كلمة: إعادة العدّ كل ٥ ثوانٍ كانت بتكدّس عدّات كتب
  // متنافسة على الشبكة فلا واحد فيهم يخلص، ويفضل العدد «…» فوق الدقيقة.
  if (countsAllInFlight.has(key)) return countsAllInFlight.get(key);
  const p = (async () => {
    const toks = [...new Set(tokenize(q))].filter(Boolean);
    const out = CARD_KEYS.map(k => ({ ...FAM.find(f => f.key === k), n: 0 }));
    if (!toks.length) return out;
    const withCap = pr => Promise.race([
      pr,
      new Promise((_, reject) => setTimeout(() => reject(new Error('count timeout')), 25000))
    ]);
    await Promise.all(out.map(async f => {
      try {
        if (f.kind === 'mag') f.n = await withCap(countMagazines(toks));
        else if (f.key === 'books') { const bc = await withCap(booksCounts(f, toks, q)); f.n = bc.n; f.copies = bc.copies; }
        else f.n = await withCap(countFam(f, toks));
      } catch (e) { f.n = null; f.unknown = true; }
    }));
    return out;
  })();
  countsAllInFlight.set(key, p);
  // بعد الحسم: لو فيه مجهول نسمح بإعادة لاحقة واحدة، ولو كله معروف يفضل
  // الوعد نفسه مرجعًا فلا عدّ يتكرر ولا عدد معروف يرجع مجهولًا.
  p.then(rows => { if (rows.some(r => r.n === null)) countsAllInFlight.delete(key); },
         () => countsAllInFlight.delete(key));
  return p;
}

// مكان شريط البحث: الكروت (شريط الأقسام + كروت التصنيفات) بتتحط تحته مباشرة وقبل النتائج
function searchAnchor() {
  return document.getElementById('search-form') || document.querySelector('.searchbox') ||
    document.querySelector('form.search') || document.querySelector('.search') || null;
}

function cardsEl() {
  let el = document.getElementById('fam-cards');
  if (el) return el;
  el = document.createElement('section');
  el.id = 'fam-cards';
  el.className = 'famcards';
  el.hidden = true;
  const tb = document.getElementById('typebar');
  const a = tb || searchAnchor();
  if (a) { a.insertAdjacentElement('afterend', el); return el; }
  const hero = document.querySelector('.hero');
  if (!hero) return null;
  hero.insertAdjacentElement('afterend', el);
  return el;
}

let famRows = null, famQuery = '', famOver = {};

function famCardHTML(r, query) {
  const t = (window.SITE && window.SITE.texts) || {};
  const label = t['family.' + r.key] || r.title || r.key;
  const n = famOver[r.key] !== undefined ? famOver[r.key] : r.n;
  if (!n) {
    return '<div class="famcard empty" data-fam="' + r.key + '"><b>' + label + '</b><span>' + (ZERO_TEXT[r.key] || 'لا نتائج') + '</span></div>';
  }
  let txt = phrase(n, r.forms);
  if (r.key === 'books' && r.copies && r.copies > n) {
    txt += ' · ' + phrase(r.copies, ['نسخة واحدة', 'نسختان', 'نسخ', 'نسخة']);
  }
  return '<a class="famcard" data-fam="' + r.key + '" href="' + r.url + '?q=' + encodeURIComponent(query) + '"><b>' + label
    + '</b><span>' + txt + '</span></a>';
}

function paintFamCards() {
  const el = document.getElementById('fam-cards');
  if (!el || !famRows) return;
  const cap = +(window.SITE && window.SITE.limits && window.SITE.limits.home_family_cards || 5);
  const shown = famRows.filter(r => (famOver[r.key] !== undefined ? famOver[r.key] : r.n) > 0).slice(0, Math.max(1, cap));
  if (!shown.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.innerHTML = '<div class="wrap"><div class="famcards-grid">' + shown.map(r => famCardHTML(r, famQuery)).join('') + '</div></div>';
  el.hidden = false;
}

export async function renderFamCards(q) {
  // كروت العائلات الأربعة اتشالت خلاص — مفيش إلا شريط الأقسام الصغير
  const old = document.getElementById('fam-cards');
  if (old) old.remove();
  return;
  const el = cardsEl();
  if (!el) return;
  const query = String(q || '').trim();
  const picks = document.getElementById('picks');
  if (!query) {
    famRows = null; famQuery = ''; famOver = {};
    el.hidden = true; el.innerHTML = '';
    if (picks) picks.hidden = false;
    return;
  }
  const rows = await countsAll(query);
  famRows = rows; famQuery = query; famOver = {};
  // العدد ممكن يكون وصل قبل ما الكروت تترسم — ناخده من search.js لو موجود
  const t = window.__thesCounts;
  if (t && t.q === famQuery) famOver.theses = t.total;
  paintFamCards();
  if (picks) picks.hidden = true;
}

// عدد الرسائل في الكارت = نفس رقم صفحة الرسائل بالظبط (search.js هو اللي بيحسبه).
document.addEventListener('thes-counts', () => {
  const t = window.__thesCounts;
  if (!t || !t.q || !famRows || t.q !== famQuery) return;
  if (famOver.theses === t.total) return;
  famOver.theses = t.total;
  paintFamCards();
});

// عدّ الأعمال والنسخ من كل الـrefs (مش من شريحة محمّلة)
export async function worksFromRefs(refs) {
  const copies = refs.length;
  if (!copies) return { works: 0, copies: 0 };
  const byShard = new Map();
  for (const ref of refs) {
    const i = ref.lastIndexOf(':');
    const sh = ref.slice(0, i), idx = parseInt(ref.slice(i + 1), 10);
    if (!byShard.has(sh)) byShard.set(sh, []);
    byShard.get(sh).push(idx);
  }
  const works = new Set();
  const shards = [...byShard.keys()];
  // كل الشظايا بالتوازي مرة واحدة، لا دفعات متسلسلة تعلّق العدّ
  const maps = await Promise.all(shards.map(sh => loadJSON('data/books/work/' + sh + '.json', WORKS_V, 'low').catch(() => null)));
  let complete = true;
  for (let j = 0; j < shards.length; j++) {
    const map = maps[j];
    if (!Array.isArray(map)) { complete = false; continue; }
    for (const idx of byShard.get(shards[j])) {
      if (map[idx] != null) works.add(map[idx]); else complete = false;
    }
  }
  return { works: works.size, copies, complete };
}


// ---------- شريط أزرار الأنواع في نتائج البحث (نفس شكل شريط التصفح) ----------
// يظهر زر لكل قسم فيه نتائج فعلًا فقط، و«الكل» دائمًا كإجمالي. القسم الحالي مفعّل، والباقي روابط لصفحاتها بنفس البحث.

// عبارة طويلة بلا نتائج: إعادة تلقائية بأهم الكلمات (إسقاط كلمات الربط
// والكلمات العامة القصيرة تدريجيًا) مع تنبيه واضح للزائر، بدل صفر ميت.
const RELAX_GENERIC = new Set(['اثر','دور','واقع','دراسه','تطوير','استخدام','تطبيق','تحليل','تقويم','تقييم','علاقه','مستوي','مدي','نحو','بين','لدي','عند','خلال','ضمن','حول','عبر','وفق','حسب','بشان','ايضا','فقط','اكثر','اقل','جدا','غير','كل','بعد','قبل','مع','في','من','علي','عن','الي','ان','ما','لا','هو','هي','تم','يتم','كان','كانت','يكون','تكون','هذا','هذه','ذلك','تلك','التي','الذي','الذين']);
function relaxCandidates(toks) {
  const scored = toks.map((t, i) => ({ t, i, keep: t.length + (t.startsWith('ال') ? 2 : 0) + (toks.length - i) * 0.5 - (RELAX_GENERIC.has(t) ? 6 : 0) }));
  const dropOrder = scored.slice().sort((a, b) => a.keep - b.keep).map(x => x.i);
  const out = [];
  const dropped = new Set();
  for (const i of dropOrder) {
    if (toks.length - dropped.size <= 1) break;
    dropped.add(i);
    const cand = toks.filter((_, j) => !dropped.has(j));
    if (cand.length) out.push(cand);
    if (out.length >= 10) break;
  }
  return out;
}
async function tryRelaxZero(query) {
  const toks = [...new Set(tokenize(query))].filter(Boolean);
  if (toks.length < 2) return false;
  // إعادة سابقة وصلت لصفر آخر: نكمل الإسقاط من العبارة الأصلية،
  // لا إعادة صامتة تقف عند صفر بلا تنبيه.
  const origin = (window.__relaxNotice && window.__relaxNotice.to === query)
    ? window.__relaxNotice.from : query;
  for (const cand of relaxCandidates(toks)) {
    const relaxed = cand.join(' ');
    if (relaxed === query) continue;
    let rows = [];
    try { rows = await countsAll(relaxed); } catch (e) { rows = []; }
    const total = rows.some(r => r.n === null) ? null : rows.reduce((n, r) => n + (r.n || 0), 0);
    if (!total) continue;
    window.__relaxNotice = { from: origin, to: relaxed };
    const input = document.getElementById('q');
    const form = document.getElementById('search-form');
    if (!input || !form) return false;
    input.value = relaxed;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  }
  return false;
}

let tbarSeq = 0;
const tbarCache = new Map();
const tbarInFlight = new Map();
export function renderTypeBar(q, cur) {
  // نداءان متزامنان لنفس البحث (مبكر + بعد الرسائل) كانا يسبّقان بعضهما
  // في إعادة الصفر فيضيع سرد الكلمات المخففة. نداء واحد جارٍ لكل بحث.
  const key = String(q || '').trim() + '|' + cur;
  if (tbarInFlight.has(key)) return tbarInFlight.get(key);
  const p = renderTypeBarInner(q, cur).finally(() => tbarInFlight.delete(key));
  tbarInFlight.set(key, p);
  return p;
}
async function renderTypeBarInner(q, cur) {
  const query = String(q || '').trim();
  const old = document.getElementById('typebar');
  const seq = ++tbarSeq;
  if (!query) { if (old) old.remove(); return; }
  // أولوية مطلقة لكروت أول بلوك: السرد يبدأ فورًا بأعداد مجهولة مؤقتًا،
  // والعدّ يمشي بالتوازي ويندمج عند وصوله — العدّ قبل الكروت كان
  // يعلّق أول بلوك فوق الدقيقة رغم وصول الأعداد نفسها.
  if (isHome() && cur === 'all' && ML.q !== query) {
    let bar0 = old;
    if (!bar0) {
      bar0 = document.createElement('div'); bar0.id = 'typebar'; bar0.className = 'tbar';
      const hero0 = document.querySelector('.hero');
      if (hero0 && hero0.parentElement === document.body) hero0.insertAdjacentElement('afterend', bar0);
      else document.body.appendChild(bar0);
    }
    loadMergedHome(query, CARD_KEYS.map(k => ({ key: k, n: null })))
      .catch(e => console.warn('[alfihrist] loadMergedHome early failed', e));
  }
  let rows = tbarCache.get(query);
  if (!rows) {
    // العدّ يمشي بالتوازي مع بحث الرسائل وكروت أول بلوك؛ انتظار رسم
    // الرسائل كان يضيف ثوانيَ تسلسلية قبل بدء الكتب/المقالات أصلًا.
    try { rows = await countsAll(query); } catch (e) { console.warn('[alfihrist] countsAll failed', e); rows = []; }
    if (!rows.some(r => r.n === null)) tbarCache.set(query, rows);
  }
  // رقم الرسائل في الشريط = نفس رقم العدّاد اللي شافه الزائر (مصدر واحد، مش حساب تاني)
  const tc0 = window.__thesCounts;
  if (tc0 && String(tc0.q || '').trim() === query) {
    const th = rows.find(r => r.key === 'theses');
    if (th && Number(tc0.total) >= 0) th.n = Number(tc0.total);
  }
  if (seq !== tbarSeq) return;
  const t = (window.SITE && window.SITE.texts) || {};
  const have = rows.filter(r => r.n === null || r.n > 0);
  const total = have.some(r => r.n === null) ? null : have.reduce((n, r) => n + (r.n || 0), 0);
  const nf = n => Number(n).toLocaleString('en-US');
  if (!total && !have.some(r => r.n === null)) {
    if (isHome() && cur === 'all') {
      // الهيكل يفضل ظاهرًا أثناء محاولة الإعادة بأهم الكلمات
      if (await tryRelaxZero(query)) return;
      if (seq !== tbarSeq) return;
    }
    if (isHome() && window.FHLOAD && window.FHLOAD.release) window.FHLOAD.release();
    if (old) old.remove();
    if (isHome()) {
      // مسار الصفر ينظّف كل بقايا حالة البحث: لا عنوان «نتائج البحث» ولا سطر
      // «جارٍ البحث…» ولا فلاتر/قائمة/تلميحات عالقة تحت كارت الصفر.
      loadMergedHome('');
      window.__mergedTotal = { q: query, total: 0, done: true, html: 'لا نتائج في جميع الأقسام لـ <span class="q">«' + mlEsc(query) + '»</span>' };
      const rs = document.getElementById('results');
      if (rs) { rs.hidden = true; rs.style.display = 'none'; }
      ['res-title', 'res-sub', 'res-count', 'res-time', 'filters', 'res-list', 'res-pager'].forEach(id => {
        const e = document.getElementById(id); if (e) e.innerHTML = '';
      });
      const more0 = document.getElementById('res-more');
      if (more0) { more0.style.display = 'none'; more0.onclick = null; }
      document.querySelectorAll('#fam-empty, .search-hint, #xfam-hint').forEach(e => e.remove());
    }
    const ml0 = document.getElementById('mlist-wrap');
    if (isHome()) {
      let box = ml0;
      if (!box) {
        box = document.createElement('section'); box.id = 'mlist-wrap'; box.className = 'mlist-wrap';
        const wrap0 = document.getElementById('search-results-wrap');
        const anchor = document.getElementById('fam-cards') || document.querySelector('.hero') || document.querySelector('main');
        if (wrap0) wrap0.insertAdjacentElement('beforebegin', box);
        else if (anchor) anchor.insertAdjacentElement('afterend', box);
      }
      const rn = window.__relaxNotice;
      const rnNote = rn && (rn.to === query || rn.from === query)
        ? '<p>لا توجد نتائج لكل كلمات «' + mlEsc(rn.from) + '» — جرّبنا أهم الكلمات: «' + mlEsc(rn.to) + '» ولم نجد نتائج أيضًا.</p>' : '';
      if (box) box.innerHTML = '<div class="mlist-zero"><strong>لا توجد نتائج مطابقة</strong>'
        + rnNote
        + '<p>لا يوجد سجل يحتوي كل كلمات «' + mlEsc(query) + '». جرّب كلمة واحدة، أو تصفّح <a href="isced.html">التخصصات</a>.</p></div>';
    } else if (ml0) ml0.remove();
    return;
  }
  const chip = (href, label, n, on) => (on
    ? '<span class="tchip on" aria-current="true">' + label + ' (' + (n === null ? '…' : nf(n)) + ')</span>'
    : '<a class="tchip" href="' + href + '">' + label + ' (' + (n === null ? '…' : nf(n)) + ')</a>');
  const html = chip('index.html?q=' + encodeURIComponent(query), 'الكل', total, cur === 'all')
    + have.map(r => chip(r.url + '?q=' + encodeURIComponent(query), t['family.' + r.key] || r.title || r.key, r.n, r.key === cur)).join('');
  // old اتقرا قبل إنشاء الشريط المبكر bar0، فإعادة استخدامه هنا كانت
  // تنشئ شريطًا ثانيًا: صف أعداد كاملة وصف «…» مكرر فوقه. الشريط واحد
  // دائمًا، وأي مكرر قديم يتشال.
  document.querySelectorAll('#typebar').forEach((b, i) => { if (i > 0) b.remove(); });
  let bar = document.getElementById('typebar') || old;
  if (!bar) { bar = document.createElement('div'); bar.id = 'typebar'; bar.className = 'tbar'; bar.setAttribute('role', 'navigation'); bar.setAttribute('aria-label', 'أقسام نتائج البحث'); }
  bar.innerHTML = html;
  if (cur === 'all') { bar.setAttribute('data-merged', '1'); }
  if (cur === 'all') {
    // الشريط والسرد بره الـhero دايمًا: renderFamCards بيمسح #fam-cards، والرجوع لخانة
    // البحث بيحطهم جوه عمود الـhero الضيق فالكروت تصغر (~300px) رغم قاعدة الـ594px.
    const wrap = document.getElementById('search-results-wrap');
    const fc = document.getElementById('fam-cards');
    const hero = document.querySelector('.hero');
    // الشريط لازم يكون ابن body بعد الـhero مباشرة: لو اتحط قبل wrap وهو جوه عمود
    // الـhero (أو wrap نفسه اتنقل هناك) الكروت بتنحصر في ~300px مهما كانت قاعدة العرض.
    if (hero && hero.parentElement === document.body) { if (bar.previousElementSibling !== hero) hero.insertAdjacentElement('afterend', bar); }
    else if (wrap) { if (bar.nextElementSibling !== wrap) wrap.insertAdjacentElement('beforebegin', bar); }
    else if (fc) { if (bar.nextElementSibling !== fc) fc.insertAdjacentElement('beforebegin', bar); }
    else if (!bar.isConnected) {
      const a = searchAnchor();
      const target = document.querySelector('.result-top') || document.getElementById('res-count') || document.getElementById('res-list');
      if (a) a.insertAdjacentElement('afterend', bar);
      else if (target) target.insertAdjacentElement('beforebegin', bar);
    }
    loadMergedHome(query, rows).catch(e => console.warn('[alfihrist] loadMergedHome failed', e));
  } else {
    const target = document.querySelector('.result-top') || document.getElementById('rescount') || document.getElementById('res-list') || document.getElementById('list');
    if (!bar.isConnected) {
      const a = searchAnchor();
      if (a) a.insertAdjacentElement('afterend', bar);
      else if (target) target.insertAdjacentElement('beforebegin', bar);
    }
  }
}


// ---------- سرد نتائج الرئيسية بنفس شكل التصفح (قائمة موحّدة + فلتر نوع داخل الصفحة) ----------
// ترتيب كروت نتائج الرئيسية من المنبع (أمر المولى ٢٧ ديسمبر): بلوكات ثابتة —
// ٥ كتب، ٥ رسائل، ٥ مقالات، ٥ مجلات، ٥ براءات (إن وجدت)، ثم تتكرر الدورة.
// القسم اللي نتائجه أقل من ٥ يظهر اللي عنده بس، والدورة تكمّل من القسم اللي بعده.
// زر «المزيد» يضيف ٢٠ كارتاً كل مرة بنفس تسلسل البلوكات.
const ML_ORDER = ['books', 'theses', 'articles', 'magazines', 'patents'];
const ML = { q: '', gen: 0, items: { books: [], theses: [], articles: [], magazines: [], patents: [] }, filter: 'all', shown: 25, rows: null, src: {}, seen: new Map(), done: {}, proven: {}, layerCounts: {}, provenLayer: {}, reloaders: {}, busy: false, thesQ: '', waiting: null, waitingLayer: null, retryTimer: null, ensureQueued: false };
const ML_LABEL = { books: 'كتاب', theses: 'رسالة', articles: 'مقالة', magazines: 'مجلة', patents: 'براءة' };
const ML_TITLE = { books: 'الكتب والمخطوطات', theses: 'الرسائل العلمية', articles: 'المقالات العلمية', magazines: 'المجلات العلمية', patents: 'براءات الاختراع' };
const mlEsc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const mlSleep = ms => new Promise(r => setTimeout(r, ms));

// بناء السرد بطبقات عالمية قبل ترتيب الأقسام (أمر أسامة ٢٧ ديسمبر):
// طبقة العنوان الأساسي في كل الأقسام أولًا، ثم طبقة العنوان الفرعي/المؤلف،
// ثم الباقي؛ وداخل كل طبقة بلوكات الخمسات كتب→رسائل→مقالات→مجلات→براءات.
// قسم طبقتُه الحالية لسه ما حُسمت (عددها أكبر مما وصل أو مجهول، ومن غير
// استنفاد مثبت للطبقة) يحجز بلوكه: البناء يقف عنده ولا يعرض قسمًا بعده
// ولا طبقة أدنى، مهما اختلفت الأعداد بين كلمات البحث.
function mlBuildRows(use, items, proven, cnt, layerCounts, provenLayer) {
  const rows = [];
  const buckets = {};
  for (const k of use) {
    buckets[k] = [[], [], [], []];
    for (const it of items[k] || []) buckets[k][Math.min(3, Math.max(0, it.layer || 0))].push(it);
    // داخل الطبقة: العبارة الدقيقة متجاورة في العنوان أولًا
    buckets[k].forEach(b => b.sort((a, b2) => (b2.phrase || 0) - (a.phrase || 0)));
  }
  const idx = {};
  use.forEach(k => { idx[k] = [0, 0, 0, 0]; });
  let waiting = null, waitingLayer = null, stop = false;
  for (let layer = 0; layer < 4 && !stop; layer++) {
    while (!stop) {
      let progressed = false;
      for (let i = 0; i < use.length && !stop; i++) {
        const k = use[i];
        let took = 0;
        for (let n = 0; n < 5; n++) {
          const r = buckets[k][layer][idx[k][layer]];
          if (!r) break;
          rows.push(r); idx[k][layer]++; took++; progressed = true;
        }
        if (took < 5) {
          const known = layerCounts && layerCounts[k] ? layerCounts[k][layer] : null;
          const provenL = !!(proven[k] || (provenLayer && provenLayer[k] && provenLayer[k][layer]));
          const mayHaveMore = known === null || known === undefined
            ? (cnt[k] === null || cnt[k] === undefined || cnt[k] > 0)
            : known > idx[k][layer];
          if (!provenL && mayHaveMore) { waiting = k; waitingLayer = layer; stop = true; }
        }
      }
      if (!progressed) break;
    }
  }
  return { rows, waiting, waitingLayer };
}

// عدد الكروت المطلوب تحميلها من كل قسم لملء المعروض الحالي، بمحاكاة
// الطبقات والبلوكات على أعداد الطبقات المعلنة من الفهرس. عدد طبقة مجهول
// يوقف المحاكاة عند بلوكه (نطلب خمسة لملئه) ولا نتجاوزه لطبقة أدنى.
function mlDesiredCounts(use, layerCounts, cnt, target) {
  const desired = {};
  // ضمان بلوك لكل قسم له نتائج في أول عرض، قبل تكرار أي قسم آخر
  use.forEach(k => { desired[k] = cnt[k] === null || cnt[k] === undefined ? 5 : Math.min(5, cnt[k] || 0); });
  let remaining = target;
  for (let layer = 0; layer < 4 && remaining > 0; layer++) {
    const alloc = {};
    use.forEach(k => { alloc[k] = 0; });
    while (remaining > 0) {
      let progressed = false;
      for (const k of use) {
        if (remaining <= 0) break;
        const known = layerCounts && layerCounts[k] ? layerCounts[k][layer] : null;
        if (known === null || known === undefined) {
          if (cnt[k] === 0) continue;
          desired[k] = Math.max(desired[k], Math.min(5, remaining));
          return desired;
        }
        const take = Math.min(5, Math.max(0, known - alloc[k]), remaining);
        if (take > 0) { alloc[k] += take; desired[k] = Math.max(desired[k], alloc[k]); remaining -= take; progressed = true; }
      }
      if (!progressed) break;
    }
  }
  return desired;
}

// ملحوظة «جارٍ تحميل…» للمعروض الحالي فقط: لو البلوك المطلوب اكتمل على
// الشاشة تختفي فورًا، حتى لو فيه قسم لسه بيتحمّل لبلوك بعد المعروض أو
// لتحميل خلفي. لا تظهر إلا والمعروض فعلًا ناقص ومنتظر قسمًا يحجز بلوكه.
function mlWaitingNote(builtWaiting, displayedCount, target) {
  return displayedCount >= target ? null : builtWaiting;
}
function mlDisplayState(use, items, proven, cnt, target, layerCounts, provenLayer, guarantee) {
  const built = mlBuildRows(use, items, proven, cnt, layerCounts, provenLayer);
  let shownRows = built.rows.slice(0, target);
  let rows = built.rows;
  let guaranteeWaiting = null;
  if (guarantee && use.length > 1) {
    // أول عرض: بلوك (حتى ٥) من كل قسم له نتائج قبل تكرار قسم آخر،
    // حتى لو طبقة القسم أدنى. الباقي يملأ بترتيب الطبقات والبلوكات.
    const reserved = [];
    const reservedSet = new Set();
    for (const k of use) {
      const want = cnt[k] === null || cnt[k] === undefined ? 5 : Math.min(5, cnt[k] || 0);
      if (!want) continue;
      const best = (items[k] || []).slice().sort((a, b) =>
        (Math.min(3, a.layer || 0) - Math.min(3, b.layer || 0)) || ((b.phrase || 0) - (a.phrase || 0)));
      if (best.length < want && !proven[k] && !guaranteeWaiting) guaranteeWaiting = k;
      for (const it of best.slice(0, want)) { reserved.push(it); reservedSet.add(it); }
    }
    const rest = built.rows.filter(it => !reservedSet.has(it));
    rows = reserved.concat(rest);
    shownRows = rows.slice(0, target);
  }
  const waiting = guaranteeWaiting || mlWaitingNote(built.waiting, shownRows.length, target);
  return { rows, shownRows, builtWaiting: built.waiting, waiting, waitingLayer: waiting ? built.waitingLayer : null };
}
function mlCurrentDisplay() {
  const cnt = mlCounts();
  const keys = ML_ORDER.filter(k => cnt[k] === null || cnt[k] > 0);
  const use = ML.filter === 'all' ? keys : keys.filter(k => k === ML.filter);
  return { cnt, keys, use, state: mlDisplayState(use, ML.items, ML.proven, cnt, ML.shown, ML.layerCounts, ML.provenLayer, ML.filter === 'all') };
}

function mlCounts() {
  const c = {};
  for (const k of Object.keys(ML.items)) {
    // null = العدد لسه مش معروف (مهلة عدّ): قسم حاضر يحجز بلوكه، مش صفر كاذب
    // يخليه يختفي فتتجاوزه الأقسام اللي بعده.
    c[k] = ML.rows && ML.rows[k] !== undefined ? ML.rows[k] : ML.items[k].length;
  }
  return c;
}
function mlProve(k) { ML.done[k] = true; ML.proven[k] = true; ML.provenLayer[k] = [true, true, true, true]; }
function mlLayerBounds(counts) {
  let at = 0;
  return (counts || [0, 0, 0]).map(n => (at += n || 0));
}
function mlSetLayerCounts(k, counts) {
  if (!Array.isArray(counts)) return;
  const prev = ML.layerCounts[k] || [null, null, null, null];
  // عدد طبقة معروف لا يرجع مجهولًا أبدًا بسبب سباق/رفض لاحق
  ML.layerCounts[k] = [0, 1, 2, 3].map(layer =>
    counts[layer] === null || counts[layer] === undefined ? prev[layer] : counts[layer]);
  ML.provenLayer[k] = ML.provenLayer[k] || [false, false, false, false];
  ML.layerCounts[k].forEach((n, layer) => { if (n === 0) ML.provenLayer[k][layer] = true; });
}
// العدد المعروف حكم نهائي: لا يُكتب فوقه مجهول، ولا ينقص. المجهول يُعلَّم
// فقط لو العدد أصلًا غير معروف، فلا يختفي رقم ظهر للزائر (الزبير).
function mlSetKnownCount(k, n) {
  if (n === null || n === undefined || !(n >= 0)) return;
  ML.rows = ML.rows || {};
  ML.rows[k] = Math.max(ML.rows[k] || 0, n);
}
function mlMarkUnknown(k) {
  ML.rows = ML.rows || {};
  if (ML.rows[k] === undefined) ML.rows[k] = null;
  // طبقات معروفة تبقى معروفة؛ الاستنفاد يُثبت عند تجاوز حدودها في المسح
  if (!ML.layerCounts[k]) ML.layerCounts[k] = [null, null, null, null];
}

function mlKey(it) {
  const r = it.r || [];
  if (it.k === 'books') {
    // تجميع النسخ/الطبعات تحت عمل واحد: عنوان رئيسي + أول مؤلف،
    // مع حفظ رقم الجزء/المجلد فلا تندمج أجزاء مختلفة.
    const vol = (norm(cleanTitle(r[1])).match(/(?:الجزء|جزء|المجلد|مجلد)\s+(\S+)|(?:^|\s)ج\s+(\S+)/) || []).slice(1).find(Boolean) || '';
    return 'books|' + bookGroupKey(cleanTitle(r[1]), r[2] || '') + '|' + vol;
  }
  if (it.k === 'theses') return 'theses|' + (r[7] || norm(cleanTitle(r[0])) + '|' + norm(r[1] || ''));
  if (it.k === 'magazines') return 'magazines|' + norm(cleanTitle(r[0]));
  const author = splitAuthorAffil(r[2]).author[0] || '';
  return it.k + '|' + norm(cleanTitle(r[1])) + '|' + norm(String(author).split(/[;,،]/)[0]);
}
function mlAppend(k, items) {
  let added = 0;
  const toks = [...new Set(tokenize(ML.q))].filter(Boolean);
  for (const it of items || []) {
    // حارس مركزي عند بوابة السرد: لا يدخل كارت مقالة/كتاب/براءة/مجلة
    // إلا بمطابقة حقيقية في حقل مفهرس، مهما كان المسار اللي جابه
    // (مرجع منزاح، حصاد، أو حالة قديمة). الرسائل وحدها قد تطابق في
    // ملخص/سجل كامل خارج الكارت، فتحققها في enrichTheses.
    if (k !== 'theses' && toks.length) {
      const layer = verifiedLayer(k, it.r, toks);
      if (layer < 0) continue;
      it.layer = layer;
    }
    if (it.phrase === undefined) it.phrase = phraseScore(k, it.r, toks);
    const key = mlKey(it);
    const prev = ML.seen.get(key);
    if (prev) { prev.copies = (prev.copies || 1) + 1; continue; }
    it.copies = it.copies || 1;
    ML.seen.set(key, it); ML.items[k].push(it); added++;
  }
  return added;
}
// تحميل كروت قسم حتى يكتمل المطلوب (want) أو يثبت استنفاد مصدره.
// «done» تعني الاستنفاد المثبت فقط: جُرّبت كل مراجع المصدر. البطء أو فشل
// طلب أو مهلة لا تعني انتهاء القسم أبدًا — كانت المهلة تعلّمه منتهيًا وهو
// لم يصل، فيتحرر حجز بلوكه وتفيض الكتب مكانه (النحو/الشعر).
async function mlLoadChunk(k, want, gen) {
  const src = ML.src[k];
  if (!src || ML.proven[k]) return 0;
  const need = Math.max(1, want || 5);
  const toks = [...new Set(tokenize(ML.q))].filter(Boolean);
  if (k === 'magazines') {
    const part = (src.hits || []).slice(src.pos, src.pos + Math.max(need, 25));
    src.pos += part.length;
    if (src.pos >= (src.hits || []).length) mlProve(k);
    return mlAppend(k, part.map(x => ({ k: 'magazines', r: x, layer: 0 })));
  }
  if (k === 'theses') {
    if (!window.__thesFetch) {
      // صفر مثبت من قائمة الرسائل بلا مصدر جلب: استنفاد، لا إعادة للأبد
      const t0 = window.__thesList;
      if (t0 && t0.q === ML.q && !(t0.total > 0)) { ML.rows.theses = ML.items.theses.length; mlProve(k); }
      return 0;
    }
    let added = 0;
    for (let round = 0; round < 8 && added < need && !ML.proven[k]; round++) {
      if (gen !== undefined && gen !== ML.gen) return added;
      const beforePos = src.pos;
      const got = await window.__thesFetch(src.pos, 24);
      if (gen !== undefined && gen !== ML.gen) return added;
      src.pos = got.next;
      src.thesMissing = (src.thesMissing || 0) + Math.max(0, (got.next - beforePos) - got.rows.length);
      if (got.rows.length) {
        const beforeItems = ML.items[k].length;
        added += mlAppend(k, await enrichTheses(got.rows, toks, 1000));
        if (ML.items[k].length - beforeItems < got.rows.length) {
          // مرشح مرفوض لا يمحو عددًا معروفًا ظهر للزائر
          mlMarkUnknown(k);
        }
      }
      if (got.layerCounts) mlSetLayerCounts(k, got.layerCounts);
      if (ML.layerCounts[k]) {
        const bounds = mlLayerBounds(ML.layerCounts[k]);
        ML.provenLayer[k] = ML.provenLayer[k] || [false, false, false, false];
        bounds.forEach((bound, layer) => {
          if (src.pos >= bound) ML.provenLayer[k][layer] = true;
        });
      }
      if (src.pos >= got.total) {
        // سجلات ناقصة التحميل ما تعلنش القسم منتهيًا: نعيد من الأول لاحقًا.
        // أما مصدر كامل بلا مطابقة حقيقية فقسمه يختفي تمامًا بقانون أسامة.
        if (src.thesMissing && (src.missingRounds = (src.missingRounds || 0) + 1) <= 2) src.pos = 0;
        else if (src.thesMissing) mlProve(k);
        else {
          if (!ML.items[k].length) { ML.rows[k] = 0; mlSetLayerCounts(k, [0, 0, 0, 0]); }
          else if (ML.items[k].length < got.total) mlMarkUnknown(k);
          mlProve(k);
        }
        break;
      }
      // صفحة فاضية قبل آخر النتائج: سجلاتها مش متاحة، نكمّل من اللي بعدها
      // بدل إعلان انتهاء الرسائل كلها وهي آلاف.
    }
    return added;
  }
  // كتب/مقالات/براءات: دفعات صغيرة على قد البلوك المطلوب، مش ٨٠ مرجعًا
  // وشظايا meta بتاعتهم مرة واحدة — ده كان بيعدّي مهلة العائلة في الكلمات
  // الشائعة فالقسم يتعلم منتهيًا قبل ما يوصل منه كارت واحد.
  let added = 0;
  let deadBatches = 0;
  while (added < need && !ML.proven[k]) {
    if (gen !== undefined && gen !== ML.gen) return added;
    const entries = (src.refs || []).slice(src.pos, src.pos + 12);
    const refs = entries.map(e => e.ref);
    if (!refs.length) {
      const cnt0 = mlCounts()[k];
      // مراجع فاضية وعدد معلن/مجهول أكبر: تعداد ناقص، مش استنفاد مثبت.
      if (cnt0 === 0 || (cnt0 !== null && ML.items[k].length >= cnt0)) mlProve(k);
      else if (ML.reloaders[k]) { delete ML.src[k]; }
      break;
    }
    const loadRef = async ref => {
      const cut = ref.lastIndexOf(':');
      const sh = ref.slice(0, cut), idx = parseInt(ref.slice(cut + 1), 10);
      try {
        // مهلة وإجهاض حقيقيان داخل gz.js؛ سباق ٨ ثوانٍ القديم كان
        // يترك الطلب حيًا ماسكًا الاتصال وإعادة المحاولة ترجع للوعد نفسه.
        const rows = await loadJSON(src.f.meta + sh + '.json', null, 'high');
        return { rec: (rows && rows[idx]) || null, rows: Array.isArray(rows) ? rows : null, sh: sh };
      } catch (e) { return { rec: null, rows: null, sh: sh }; }
    };
    let loaded = await Promise.all(refs.map(loadRef));
    if (loaded.some(x => !x.rec)) {
      // إعادة واحدة للمراجع اللي ما وصلتش قبل تجاوزها
      await mlSleep(700);
      loaded = await Promise.all(refs.map((ref, i) => loaded[i].rec ? Promise.resolve(loaded[i]) : loadRef(ref)));
    }
    const recs = loaded.map(x => x.rec);
    if (gen !== undefined && gen !== ML.gen) return added;
    src.pos += refs.length;
    src.failedRefs = src.failedRefs || new Set();
    refs.forEach((ref, i) => { if (recs[i]) src.failedRefs.delete(ref); else src.failedRefs.add(ref); });
    const foundEntries = entries.filter((e, i) => recs[i]);
    const found = recs.filter(Boolean);
    if (!found.length) {
      // دفعة ميتة كاملة: ممكن شبكة واقعة. بعد ٣ دفعات نرجع ونعيد المحاولة
      // لاحقًا من حيث وقفنا، من غير إعلان استنفاد كاذب.
      if (++deadBatches >= 3) break;
      continue;
    }
    deadBatches = 0;
    const en = await enrich(k, found, toks, 1000);
    const rejected = found.length - en.count;
    if (rejected > 0) {
      // posting كاذب/منزاح: عدد القسم وطبقاته من الفهرس باطلان كحكم،
      // فيبقيا مجهولين لحد الاستنفاد، ولا يظهر إلا المتحقق منه.
      src.rejected = (src.rejected || 0) + rejected;
      // رفض مرشح لا يمحو عددًا معروفًا (فهرس المقالات أعيد بناؤه ومراجعه
      // صحيحة)؛ المجهول يبقى مجهولًا فقط لو لم يُعرف أصلًا
      mlMarkUnknown(k);
    }
    added += mlAppend(k, en.items);
    try { mlPaint(); } catch (e) {}
    // حصاد المطابقات الحقيقية من شظايا meta المحملة نفسها: مرجع المقالات
    // المنزاح بيفتح شظية فيها السجلات الحقيقية قريبة، فنعرض الحقيقي بدل
    // انتظار آلاف المراجع الكاذبة. كل محصود متحقق منه بحقوله المفهرسة.
    src.scannedShards = src.scannedShards || new Set();
    const harvest = [];
    // الحصاد علاج المراجع المنزاحة فقط: لو كل مراجع الدفعة مطابقة حقيقية
    // فمسح الشظايا وإثراء ٦٠ محصودًا كل دفعة بيعلّق «المزيد» بلا فائدة.
    if (rejected > 0) {
    const seenShard = new Set();
    for (const x of loaded) {
      if (!x.rows || seenShard.has(x.sh) || src.scannedShards.has(x.sh)) continue;
      seenShard.add(x.sh); src.scannedShards.add(x.sh);
      for (const r of x.rows) {
        const layer = verifiedLayer(k, r, toks);
        if (layer >= 0) harvest.push({ r: r, layer: layer });
      }
    }
    if (harvest.length) {
      harvest.sort((a, b) => a.layer - b.layer);
      const hen = await enrich(k, harvest.slice(0, 60).map(x => x.r), toks, 1000);
      added += mlAppend(k, hen.items);
    }
    }
    if (src.layerBounds) {
      ML.provenLayer[k] = ML.provenLayer[k] || [false, false, false, false];
      src.layerBounds.forEach((bound, layer) => {
        const failedInLayer = [...(src.failedRefs || [])].some(ref => {
          const e = (src.refs || []).find(x => x.ref === ref);
          return e && e.layer === layer;
        });
        // تجاوز حد الطبقة = مسح كل مراجعها: طبقة مثبتة حتى لو رُفض بعضها
        // أو تكرر، فلا ينتظر البلوك كروت لن تأتي (تعليق المزيد)
        if (src.pos >= bound && !failedInLayer) ML.provenLayer[k][layer] = true;
      });
    }
    if (src.pos >= (src.refs || []).length) {
      const cnt = mlCounts()[k];
      // مثبت فقط لو كل مرجع اتحلّ لسجل (التكرار/التجميع ساعتها حساب مغلق)
      // أو الكروت غطّت العدد المعلن. مراجع فاشلة = إعادة لاحقة وحجز ثابت.
      if (!src.failedRefs.size || (cnt !== null && ML.items[k].length >= cnt)) {
        if (!ML.items[k].length) { ML.rows[k] = 0; mlSetLayerCounts(k, [0, 0, 0, 0]); }
        else if (src.rejected) mlMarkUnknown(k);
        mlProve(k);
      }
      else {
        const failed = new Set(src.failedRefs);
        src.refs = (src.refs || []).filter(e => failed.has(e.ref));
        src.layerBounds = mlLayerBounds([0, 1, 2, 3].map(layer => src.refs.filter(e => e.layer === layer).length));
        ML.provenLayer[k] = [0, 1, 2, 3].map(layer => !src.refs.some(e => e.layer === layer));
        src.pos = 0; src.failedRefs = new Set(); break;
      }
    }
  }
  return added;
}

function mlNeedFor(k) {
  const cnt = mlCounts();
  if (ML.filter !== 'all') return cnt[k] === null ? ML.shown : Math.min(ML.shown, cnt[k] || ML.shown);
  const use = ML_ORDER.filter(x => cnt[x] === null || cnt[x] > 0);
  return mlDesiredCounts(use, ML.layerCounts, cnt, ML.shown)[k] || 0;
}

function mlScheduleRetry(gen) {
  if (ML.retryTimer) return;
  ML.retryTimer = setTimeout(() => {
    ML.retryTimer = null;
    if (gen === ML.gen && ML.q) mlEnsure();
  }, 2500);
}

async function mlEnsure() {
  if (!ML.q) return;
  if (!mlCurrentDisplay().state.waiting) {
    if (ML.retryTimer) { clearTimeout(ML.retryTimer); ML.retryTimer = null; }
    ML.ensureQueued = false;
    mlPaint();
    return;
  }
  if (ML.busy) { ML.ensureQueued = true; return; }
  const gen = ML.gen;
  ML.busy = true; mlPaint();
  let short = false;
  try {
    // القسم الحاجز وحده أولًا وبالتسلسل: تحميل كل الأقسام بالتوازي كان
    // يزاحم المقالات المطلوبة للبلوك، والرسم لا يحدث إلا بعد انتهاء الكل
    // فيقف «المزيد» عند +17 وملحوظة التحميل معلقة رغم وصول الكروت.
    for (let round = 0; round < 12; round++) {
      if (gen !== ML.gen) return;
      const waiting = mlCurrentDisplay().state.waiting;
      if (!waiting) break;
      const k = ML.filter === 'all' ? waiting : ML.filter;
      if (ML.proven[k]) { short = true; break; }
      if (!ML.src[k] && ML.reloaders[k]) {
        try { await ML.reloaders[k](); } catch (e) { /* إعادة لاحقة */ }
        if (gen !== ML.gen) return;
      }
      // حاجة الحاجز = بلوك خمسة على الأقل، لا تعتمد على محاكاة عدد مجهول
      const need = Math.max(mlNeedFor(k), ML.items[k].length + 5);
      const before = ML.items[k].length;
      const beforePos = ML.src[k] ? ML.src[k].pos : 0;
      try { await mlLoadChunk(k, Math.max(5, need - ML.items[k].length), gen); }
      catch (e) { short = true; break; }
      if (gen !== ML.gen) return;
      mlPaint();
      if (ML.items[k].length === before && (!ML.src[k] || ML.src[k].pos === beforePos)) { short = true; break; }
    }
    short = short || !!mlCurrentDisplay().state.waiting;
  } finally {
    if (gen === ML.gen) { ML.busy = false; mlPaint(); }
  }
  if (gen !== ML.gen) return;
  if (ML.ensureQueued) { ML.ensureQueued = false; mlEnsure(); return; }
  if (short && mlCurrentDisplay().state.waiting) mlScheduleRetry(gen);
  else if (ML.retryTimer) { clearTimeout(ML.retryTimer); ML.retryTimer = null; }
}

function mlPaint() {
  const nf = n => Number(n).toLocaleString('en-US');
  // شريط/سرد واحد فقط مهما تعددت مسارات الرسم، وبقايا بحث سابق
  // (فلاتر/قائمة رسائل/مزيد) لا تفضل ظاهرة جنب السرد الموحّد.
  document.querySelectorAll('#typebar').forEach((b, i) => { if (i > 0) b.remove(); });
  document.querySelectorAll('#mlist-wrap').forEach((b, i) => { if (i > 0) b.remove(); });
  ['res-list', 'filters', 'res-pager', 'res-more'].forEach(id => {
    const e = document.getElementById(id); if (e) e.style.display = 'none';
  });
  const host = document.getElementById('typebar');
  if (!host || !ML.q) return;
  // حارس أخير قبل الرسم نفسه: أي كارت غير رسالة بلا مطابقة حقيقية
  // في عنوانه/مؤلفه/حقله المفهرس يُحذف ولا يُرسم، حتى لو دخل الحالة
  // من مسار قديم. القسم المستنفد بلا كروت حقيقية يختفي من الشريط.
  const paintToks = [...new Set(tokenize(ML.q))].filter(Boolean);
  if (paintToks.length) {
    for (const k of ML_ORDER) {
      if (k === 'theses') continue;
      ML.items[k] = ML.items[k].filter(it => {
        const layer = verifiedLayer(k, it.r, paintToks);
        if (layer < 0) return false;
        it.layer = layer; return true;
      });
      if (ML.proven[k] && !ML.items[k].length && ML.rows) ML.rows[k] = 0;
    }
  }
  const cnt = mlCounts();
  const keys = ML_ORDER.filter(k => cnt[k] === null || cnt[k] > 0);
  const total = keys.some(k => cnt[k] === null) ? null : keys.reduce((n, k) => n + (cnt[k] || 0), 0);
  const t = (window.SITE && window.SITE.texts) || {};
  const chip = (k, label, n) => '<button type="button" class="tchip' + (ML.filter === k ? ' on' : '') + '" data-k="' + k + '">' + label + ' (' + (n === null ? '…' : nf(n)) + ')</button>';
  let h = chip('all', 'الكل', total) + keys.map(k => chip(k, t['family.' + k] || ML_TITLE[k], cnt[k])).join('');
  host.innerHTML = h;
  let list = document.getElementById('mlist-wrap');
  if (!list) {
    list = document.createElement('section'); list.id = 'mlist-wrap'; list.className = 'mlist-wrap';
    host.insertAdjacentElement('afterend', list);
  } else if (list.previousElementSibling !== host) {
    // لو الشريط اتنقل بره الـhero والسرد لسه جوه، السرد يتبعه فورًا
    host.insertAdjacentElement('afterend', list);
  }
  const use = ML.filter === 'all' ? keys : keys.filter(k => k === ML.filter);
  const display = mlDisplayState(use, ML.items, ML.proven, cnt, ML.shown, ML.layerCounts, ML.provenLayer, ML.filter === 'all');
  const rows = display.rows;
  const shown = display.shownRows;
  ML.waiting = display.waiting;
  ML.waitingLayer = display.waitingLayer;
  const toks = [...new Set(tokenize(ML.q))].filter(Boolean);
  const cardOf = it => {
    const r = it && it.r;
    if (!r) return '';
    const copiesNote = it.copies > 1 ? '<p class="cab">عدد النسخ: ' + it.copies.toLocaleString('en-US') + '</p>' : '';
    const note = (it.note || '') + (it.k === 'books' ? '' : copiesNote);
    if (it.k === 'theses') return thesisCard(r, highlight(cleanTitle(r[0]), toks), note);
    if (it.k === 'books') return bookCard(r, { note: note, titleHtml: highlight(cleanTitle(r[1]), toks), copies: it.copies > 1 ? 'عدد النسخ: ' + it.copies.toLocaleString('en-US') : '' });
    if (it.k === 'articles') return articleCard(r, { note: note, titleHtml: highlight(cleanTitle(r[1]), toks) });
    if (it.k === 'magazines') return magCard({ name: cleanTitle(r[0]), count: r[1], href: 'articles.html?journal=' + encodeURIComponent(r[0]) });
    if (it.k === 'patents') return patentCard(r, { note: note, titleHtml: highlight(cleanTitle(r[1]), toks) });
    return '';
  };
  const shownHtml = shown.map(cardOf).filter(Boolean);
  ML.waiting = shownHtml.length >= ML.shown && !display.waiting ? null : display.waiting;
  if (!ML.waiting) ML.waitingLayer = null;
  // فيه نتائج في السرد الموحّد → نشيل رسالة «لا توجد نتائج» اللي ممكن تكون جاية من مسار الرسائل
  const rc = document.getElementById('res-count');
  // أقسام اتأخرت أو فشلت: سطر واضح + عرض اللي وصل — «جارٍ…» ممنوع يفضل للأبد
  const failNote = ML.waiting
    ? ' — جارٍ تحميل ' + ML_TITLE[ML.waiting] + '…'
    : '';
  if (rc) {
    if (total !== null && total) rc.innerHTML = '<b>' + nf(total) + '</b> نتيجة في جميع الأقسام لـ <span class="q">«' + mlEsc(ML.q) + '»</span>' + failNote;
    else if (total === null) rc.innerHTML = 'جارٍ عدّ النتائج في جميع الأقسام لـ <span class="q">«' + mlEsc(ML.q) + '»</span>' + failNote;
    else if (failNote) rc.innerHTML = 'تعذّر تحميل نتائج بعض الأقسام' + failNote + ' — <a href="">إعادة المحاولة</a>';
    else rc.innerHTML = 'لا نتائج في جميع الأقسام لـ <span class="q">«' + mlEsc(ML.q) + '»</span>';
  }
  window.__mergedTotal = { q: ML.q, total: total, done: true, html: rc ? rc.innerHTML : '' };
  if (shown.length) {
    // السرد الموحّد هو النتائج الرئيسية: نخفي قائمة الرسائل المنفصلة وفلاترها عشان مفيش ازدواج.
    ['res-list', 'filters', 'res-pager', 'res-more'].forEach(id => {
      const e = document.getElementById(id); if (e) e.style.display = 'none';
    });
    clearHint();
    document.querySelectorAll('.search-hint, #xfam-hint, #fam-empty').forEach(function (e) {
      if (/لا توجد نتائج/.test(e.textContent || '')) e.remove();
    });
  }
  const hasMore = rows.length > shown.length || use.some(k => !ML.proven[k] && (cnt[k] === null || cnt[k] > ML.items[k].length || ML.src[k]));
  const waitNote = ML.waiting
    ? '<div class="mlist-zero">جارٍ تحميل ' + ML_TITLE[ML.waiting] + '…</div>'
    : '';
  const relax = window.__relaxNotice;
  const relaxNote = relax && relax.to === ML.q
    ? '<div class="mlist-zero">لا توجد نتائج لكل كلمات «' + mlEsc(relax.from) + '» — عرضنا نتائج أهم الكلمات: «' + mlEsc(relax.to) + '».</div>'
    : '';
  // عدد موجب لكن كل الكروت رُفضت بالمطابقة الحقيقية: العدد وحده لا يكفي،
  // نكمل إسقاط الكلمات من العبارة الأصلية بدل تنبيه بلا نتائج.
  if (!shown.length && !ML.waiting && !ML.busy && total > 0 && relax && relax.to === ML.q
      && window.__relaxEmptyRetry !== ML.q) {
    window.__relaxEmptyRetry = ML.q;
    setTimeout(() => { tryRelaxZero(ML.q).catch(() => {}); }, 50);
  }
  list.innerHTML = shown.length
    ? relaxNote + '<div class="cards">' + shownHtml.join('') + '</div>' + waitNote
      + (hasMore ? '<div class="more-wrap"><button class="res-more" id="ml-more" type="button" style="display:block"' + (ML.busy && ML.waiting ? ' disabled' : '') + '>' + (ML.busy && ML.waiting ? 'جارٍ التحميل…' : 'المزيد') + '</button></div>' : '')
    : (relaxNote + (waitNote || (ML.busy ? '<div class="mlist-zero">جارٍ تحميل النتائج من جميع الأقسام…</div>' : '')));
  // بوابة الهيكل: لا كشف إلا بعد حسم أعداد كل الأقسام وتجهيز أول ٢٥
  // مرتبة وزر المزيد؛ قبلها الرسم موجود لكنه محجوب بـCSS والهيكل ظاهر.
  if (document.body.classList.contains('fh-gating') && ML.filter === 'all' && ML.shown === 25) {
    const countsReady = ML_ORDER.every(k => ML.rows && ML.rows[k] !== null && ML.rows[k] !== undefined);
    const target = total === null ? 0 : Math.min(25, total);
    const moreReady = total !== null && (total <= shownHtml.length || hasMore);
    const gateExpired = ML.gateStart && Date.now() - ML.gateStart > 12000;
    if (gateExpired || (countsReady && total !== null && !ML.waiting && shownHtml.length >= target && moreReady)) {
      if (window.FHLOAD && window.FHLOAD.release) window.FHLOAD.release();
      else document.body.classList.remove('fh-gating');
    } else if (!ML.gateTimer) {
      // انتهاء السقف يُفحص عند الرسم فقط: بلا مؤقّت تفضل الكروت محجوبة
      // خلف الهيكل رغم وصولها، لو مفيش رسم جديد بعد لحظة الانتهاء.
      ML.gateTimer = setTimeout(() => {
        ML.gateTimer = null;
        if (document.body.classList.contains('fh-gating')) {
          if (window.FHLOAD && window.FHLOAD.release) window.FHLOAD.release();
          else document.body.classList.remove('fh-gating');
          mlPaint();
        }
      }, Math.max(50, 12000 - (Date.now() - (ML.gateStart || Date.now()))));
    }
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#typebar .tchip[data-k]');
  if (b) { ML.filter = b.getAttribute('data-k'); ML.shown = 25; mlPaint(); mlEnsure(); return; }
  if (e.target.id === 'ml-more' && !(ML.busy && ML.waiting)) { ML.shown += 20; mlPaint(); mlEnsure(); }
});

document.addEventListener('books-works', e => {
  const d = e.detail || {};
  if (!d.q || d.q !== ML.q || !(d.works > 0)) return;
  ML.rows = ML.rows || {};
  ML.rows.books = d.works; // تصحيح وحيد نازل: نسخ فورية ← أعمال منقّحة
  try { mlPaint(); } catch (err) {}
});

// قائمة الرسائل من search.js هي الحكم النهائي على عددها، نزولًا وصعودًا:
// عدّ الفهرس المبكر قد يكون وهميًا أو ناقصًا، و«الأكبر دائمًا» كان يثبّت
// عددًا وهميًا فينتظر البلوك كروتًا لن تأتي. وصول القائمة بلا كروت (أو
// بكل مرشحيها مرفوضين) إثبات استنفاد، لا انتظار مفتوح.
async function mlThesesArrived(t) {
  ML.found = Object.assign(ML.found || {}, { theses: t.total });
  ML.rows = ML.rows || {};
  if (t.layerCounts) mlSetLayerCounts('theses', t.layerCounts);
  if ((t.total || 0) > 0) { ML.proven.theses = false; ML.done.theses = false; }
  if (ML.thesQ !== ML.q || !ML.items.theses.length) {
    ML.thesQ = ML.q;
    const toks = [...new Set(tokenize(ML.q))].filter(Boolean);
    mlAppend('theses', await enrichTheses(t.rows, toks, 1000));
  }
  ML.src.theses = ML.src.theses || { pos: (t.rows || []).length };
  if (ML.layerCounts.theses) {
    const bounds = mlLayerBounds(ML.layerCounts.theses);
    ML.provenLayer.theses = ML.provenLayer.theses || [false, false, false, false];
    bounds.forEach((bound, layer) => {
      if (ML.src.theses.pos >= bound) ML.provenLayer.theses[layer] = true;
    });
  }
  const deliveredAll = (t.total || 0) <= (t.rows || []).length;
  ML.rows.theses = deliveredAll ? ML.items.theses.length : Math.max(t.total || 0, ML.items.theses.length);
  if (deliveredAll || ML.items.theses.length >= ML.rows.theses) mlProve('theses');
  ML.failed = (ML.failed || []).filter(x => x !== 'theses');
}

document.addEventListener('thes-list', async () => {
  const t = window.__thesList;
  if (!t || t.q !== ML.q) return;
  await mlThesesArrived(t);
  mlPaint();
  mlEnsure();
});

export async function loadMergedHome(q, rows) {
  const query = String(q || '').trim();
  const list = document.getElementById('mlist-wrap');
  if (!query) {
    // مسح البحث يلغي أي تحميل/إعادة محاولة من الاستعلام السابق نهائيًا
    ML.gen++; ML.q = ''; ML.busy = false; ML.waiting = null; ML.ensureQueued = false;
    if (ML.retryTimer) { clearTimeout(ML.retryTimer); ML.retryTimer = null; }
    if (list) list.remove();
    return;
  }
  if (ML.q === query && ML.rows && Object.keys(ML.rows).length) {
    // نداء تاني لنفس الكلمة: دمج رتيب فقط. إعادة التهيئة بعد ٣٠ ثانية كانت
    // تمحو أعدادًا معروفة وتعيدها «…» (الزبير ظهر كاملًا ثم رجع مجهولًا).
    rows.forEach(r => mlSetKnownCount(r.key, r.n));
    mlPaint(); mlEnsure();
    return;
  }
  if (window.__relaxNotice && window.__relaxNotice.to !== query) window.__relaxNotice = null;
  ML.loading = Date.now(); ML.gateStart = Date.now();
  if (ML.gateTimer) { clearTimeout(ML.gateTimer); ML.gateTimer = null; }
  ML.q = query; ML.filter = 'all'; ML.shown = 25; ML.rows = {};
  const stale = document.getElementById('mlist-wrap'); if (stale) stale.innerHTML = '';
  const tb0 = document.getElementById('typebar'); if (tb0) tb0.innerHTML = '';
  ML.gen++; const gen = ML.gen;
  if (ML.retryTimer) { clearTimeout(ML.retryTimer); ML.retryTimer = null; }
  // Map لا Set: mlAppend يستخدم get/set، وSet كانت ترمي TypeError فلا كارت يدخل السرد أبدًا
  cancelLowQueue();
  ML.items = { books: [], theses: [], articles: [], magazines: [], patents: [] }; ML.src = {}; ML.seen = new Map(); ML.done = {}; ML.proven = {}; ML.layerCounts = {}; ML.provenLayer = {}; ML.reloaders = {}; ML.busy = false; ML.thesQ = ''; ML.waiting = null; ML.waitingLayer = null; ML.ensureQueued = false;
  const cnt = {}; rows.forEach(r => { cnt[r.key] = r.n; });
  const cntOrNull = k => cnt[k] === null ? null : (cnt[k] || 0);
  ML.rows = { books: cntOrNull('books'), theses: cntOrNull('theses'), articles: cntOrNull('articles'), magazines: cntOrNull('magazines'), patents: cntOrNull('patents') };
  ML.found = { ...ML.rows };
  const toks = [...new Set(tokenize(query))].filter(Boolean);
  ML.failed = [];
  // مفيش مهلة تعلن قسمًا منتهيًا: البطء في الكلمات الشائعة (شظايا meta
  // كتيرة) كان بيعدّي ١٥ ثانية فيتعلم القسم done وهو لم يصل، ويتحرر حجز
  // بلوكه فتفيض الكتب. القسم يفضل محجوزًا لحد ما كروته توصل أو يثبت
  // استنفاد مصدره، وإعادة المحاولة شغالة طول الانتظار.
  const paintProgress = () => { if (gen === ML.gen) { try { mlPaint(); } catch (e) {} } };
  const markFailed = k => { if (!ML.failed.includes(k)) ML.failed.push(k); };
  const loadGroup = async f => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (gen !== ML.gen) return;
      try {
        const refs = await refsClassified(f.base, toks, await splitFor(f.splitUrl));
        if (gen !== ML.gen) return;
        if (refs.length) {
          const layerCounts = [0, 1, 2, 3].map(layer => refs.filter(e => e.layer === layer).length);
          mlSetLayerCounts(f.key, layerCounts);
          ML.src[f.key] = { f: f, refs: refs, pos: 0, failedRefs: new Set(), layerBounds: mlLayerBounds(layerCounts) };
          // مقالات/براءات: العدد المعلن = عدد المراجع نفسه؛ لو العدّ كان مجهولًا
          // أو أقل من المراجع، المراجع تصحّحه فورًا فالقسم ما يختفيش من السرد.
          mlSetKnownCount(f.key, refs.length);
          // الكتب: عددها الفوري نسخٌ من العدّ، وتنقيح الأعمال خلفي
          // منخفض الأولوية يصل بحدث books-works بعد ظهور الكروت.
          await mlLoadChunk(f.key, 5, gen);
          if (ML.items[f.key].length || ML.proven[f.key] || (ML.src[f.key] && ML.src[f.key].pos > 0)) {
            // صفر كروت مع تقدم في مسح مراجع كاذبة مش فشل تحميل ولا صفر مثبت:
            // mlEnsure يكمل المسح، والقسم يختفي فقط عند استنفاد المصدر بلا حقيقي.
            ML.failed = ML.failed.filter(x => x !== f.key);
            return;
          }
        } else if (ML.rows[f.key] === 0) { mlSetLayerCounts(f.key, [0, 0, 0]); mlProve(f.key); return; }
        // العدد المعلن أكبر من صفر والمراجع ما وصلتش: فشل تحميل، مش صفر
      } catch (e) { /* إعادة تحت */ }
      if (attempt < 2) await mlSleep(1500);
    }
    if (gen !== ML.gen) return;
    markFailed(f.key);
    // إعادة كاملة لاحقًا لحد ما القسم يوصل أو يثبت استنفاده
    setTimeout(() => {
      if (gen === ML.gen && ML.q === query && !ML.proven[f.key] && ML.items[f.key].length < mlNeedFor(f.key)) {
        loadGroup(f).then(() => { paintProgress(); mlEnsure(); });
      }
    }, 4000);
  };
  const loadMagazines = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (gen !== ML.gen) return;
      try {
        const hits = await magazineHits(toks);
        if (gen !== ML.gen) return;
        if (hits.length) {
          ML.rows.magazines = Math.max(ML.rows.magazines || 0, hits.length);
          mlSetLayerCounts('magazines', [hits.length, 0, 0, 0]);
          ML.src.magazines = { hits: hits, pos: 0 };
          mlAppend('magazines', hits.slice(0, 25).map(x => ({ k: 'magazines', r: x, layer: 0 })));
          ML.src.magazines.pos = Math.min(25, hits.length);
          if (ML.src.magazines.pos >= hits.length) mlProve('magazines');
          ML.failed = ML.failed.filter(x => x !== 'magazines');
          return;
        }
        if (ML.rows.magazines === 0) { mlSetLayerCounts('magazines', [0, 0, 0, 0]); mlProve('magazines'); return; }
      } catch (e) { /* إعادة تحت */ }
      if (attempt < 2) await mlSleep(1500);
    }
    if (gen !== ML.gen) return;
    markFailed('magazines');
    setTimeout(() => {
      if (gen === ML.gen && ML.q === query && !ML.proven.magazines) loadMagazines().then(() => { paintProgress(); mlEnsure(); });
    }, 4000);
  };
  // الرسائل تُنتظر فعليًا مهما طال تجهيز كروتها في الكلمات الشائعة:
  // الانتظار القديم ١٢ ثانية كان بيعلنها فاشلة ومنتهية وهي آلاف،
  // فيتحرر بلوكها وتفيض الكتب. الانتظار ينتهي بوصولها أو بتغيّر البحث.
  const loadTheses = async () => {
    const started = Date.now();
    while (gen === ML.gen && ML.q === query) {
      const t = window.__thesList;
      if (t && t.q === query) { await mlThesesArrived(t); return; }
      // مهلة قصوى: قائمة لم تصل في ٣٠ ثانية لا تحجز البلوك للأبد؛
      // يظهر ما اكتمل، ولو وصلت القائمة بعدها حدث thes-list يحيي القسم.
      if (Date.now() - started > 30000) {
        ML.rows.theses = ML.items.theses.length;
        mlProve('theses');
        paintProgress();
        return;
      }
      await mlSleep(200);
    }
  };
  GROUPS.forEach(f => { ML.reloaders[f.key] = () => loadGroup(f); });
  ML.reloaders.magazines = () => loadMagazines();
  // عدّ مجهول (مهلة) يتعاد في الخلفية لحد ما يبقى رقمًا؛ طول ما هو مجهول
  // القسم حاضر ويحجز بلوكه، ومفيش قسم بعده يتجاوزه.
  const recountUnknown = async (attempt) => {
    if (gen !== ML.gen || ML.q !== query) return;
    if (!ML_ORDER.some(k => ML.rows[k] === null)) return;
    try {
      const rows2 = await countsAll(query);
      if (gen !== ML.gen || ML.q !== query) return;
      rows2.forEach(r => mlSetKnownCount(r.key, r.n));
      const tc = window.__thesCounts;
      if (tc && String(tc.q || '').trim() === query) ML.rows.theses = Math.max(ML.rows.theses || 0, Number(tc.total) || 0);
      paintProgress(); mlEnsure();
    } catch (e) { /* إعادة تحت */ }
    if (attempt < 20 && ML_ORDER.some(k => ML.rows[k] === null)) {
      setTimeout(() => recountUnknown(attempt + 1), 5000);
    }
  };
  if (ML_ORDER.some(k => ML.rows[k] === null)) setTimeout(() => recountUnknown(0), 1000);
  ML.busy = true;
  // مهلة قصوى لبوابة الهيكل: بعد ٢٠ ثانية يظهر ما اكتمل (والإعادة
  // الخلفية تكمل الباقي) — الهيكل ممنوع يعلّق فوق الدقيقة أبدًا.
  setTimeout(() => {
    if (gen !== ML.gen || ML.q !== query) return;
    if (document.body.classList.contains('fh-gating')) {
      if (window.FHLOAD && window.FHLOAD.release) window.FHLOAD.release();
      else document.body.classList.remove('fh-gating');
      paintProgress(); mlEnsure();
    }
  }, 20000);
  paintProgress();
  await Promise.all(
    GROUPS.map(f => loadGroup(f).then(paintProgress))
      .concat([loadMagazines().then(paintProgress), loadTheses().then(paintProgress)])
  );
  if (gen !== ML.gen) return;
  ML.busy = false;
  ML.loading = 0;
  mlPaint();
  // تكميل أي قسم لسه أقل من حاجة البلوكات المعروضة (بدل ما يفضل ناقص لحد «المزيد»)
  mlEnsure();
}
