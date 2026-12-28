// تحميل JSON مضغوط من غير سيرفر: نجيب الملف .gz ونفكّه بـ DecompressionStream.
// أولوية صارمة: شظايا الكروت/الفهرس أولًا، وخرائط أعمال الكتب (٢٥٦ طلبًا)
// أخيرًا بتزامن ٢ ولا تبدأ إلا وطابور الأولوية فاضٍ — قياس حي ٢٨ ديسمبر:
// المضيف ~٢.٤ طلب/ثانية، فالخرائط وحدها ~١٠٦ ثوانٍ وكانت تخنق الكروت.
const cache = new Map();
const GZ_TIMEOUT = 12000;
const GZ_TIMEOUT_SMALL = 4000;
const SMALL_PATH = /(isced\/|manifest|counts|taxonomy|facets|isced\.json)/;
const MANIFEST_PATH = /(^|\/)search\/manifest\.json$/;
const MANIFEST_TIMEOUT = 10000;
const PLAIN_TIMEOUT = 9000;
const IX_PATH = /data\/(books|art)\/ix\//;
const IX_TIMEOUT = 30000;
const LOW_PATH = /data\/books\/work\//;

// طابور تزامن بأولوية: عالٍ حتى ٦، منخفض حتى ٢ وبشرط لا عالٍ منتظر
let hiActive = 0, loActive = 0;
const hiQueue = [], loQueue = [];
function pumpQueue() {
  while (hiActive < 6 && hiQueue.length) { hiActive++; hiQueue.shift()(); }
  // المنخفض لا يبدأ وعالٍ واحد شغال، لا منتظر فقط: خرائط الأعمال كانت
  // تبدأ لحظة فراغ طابور الانتظار وكروت الكتب لسه بتتحمّل، فتزاحمها
  // على اتصالات المضيف وتطوّل أول بلوك.
  while (loActive < 2 && !hiActive && !hiQueue.length && loQueue.length) { loActive++; loQueue.shift()(); }
}
function queued(prio, fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      fn().then(resolve, reject).finally(() => {
        if (prio === 'low') loActive--; else hiActive--;
        pumpQueue();
      });
    };
    run.resolve = resolve;
    if (prio === 'low') loQueue.push(run); else hiQueue.push(run);
    pumpQueue();
  });
}
// بحث جديد يلغي خرائط أعمال البحث السابق المنتظرة: ٢٥٦ طلبًا خلفيًا
// كانت تفضل تشبع المضيف وتسمّم عدّ/كروت البحث التالي فيرجع صفرًا كاذبًا.
export function cancelLowQueue() {
  while (loQueue.length) loQueue.shift().resolve(null);
}

// طلب واحد بمهلة تشمل الترويسات والجسم والفك، وإجهاض حقيقي عند المهلة:
// الإجهاض القديم كان بعد وصول الترويسات فقط، وفك الضغط لا يُلغى لأن
// الجسم مقفل بـpipeThrough، فالطلبات المعلقة تفضل ماسكة الاتصالات.
async function fetchText(url, ms, gz) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tm = setTimeout(() => { try { ctl && ctl.abort(); } catch (e) {} }, ms);
  try {
    const res = await fetch(url, ctl ? { signal: ctl.signal } : undefined);
    if (!res || !res.ok) return { status: res ? res.status : 0, text: null };
    if (gz) {
      if (typeof DecompressionStream === 'undefined' || !res.body) return { status: 0, text: null };
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      return { status: 200, text: await new Response(stream).text() };
    }
    return { status: 200, text: await res.text() };
  } catch (e) {
    return { status: 0, text: null }; // مهلة/إجهاض/شبكة: الطلب مات فعلًا
  } finally { clearTimeout(tm); }
}

const DATA_HOST = 'https://osamafwz.github.io/alfihrist-data/';
const MOVED = ['data/art/', 'data/books/', 'data/patents/', 'data/rec/', 'data/uni1/', 'data/uni/', 'data/isced/', 'search/'];
function candidates(url) {
  const norm = String(url).replace(/^(\.\.?\/)+/, '');
  if (MANIFEST_PATH.test(norm)) return [DATA_HOST + norm];
  for (const m of MOVED) {
    if (norm.indexOf(m) === 0) return [DATA_HOST + norm, norm];
  }
  return [url];
}

// مسارات منشورة بلا .gz أصلًا: طلب المضغوط أولًا كان 404 بصفحة كاملة
// (~٩ كيلو و~ثانية على هذا المضيف) قبل كل شظية رسائل/سجل، فيتضاعف
// عدد الطلبات وزمن أول نتيجة. العادي مباشرة لهذه المسارات فقط.
const PLAIN_ONLY = /(^|\/)data\/books\/ix\/manifest\.json$|(^|\/)data\/isced\.json$|(^|\/)data\/stats\.json$|(^|\/)search\/idx\/|(^|\/)data\/rec\//;
const NO_GZ = new Set();

async function attemptOnce(url, bust) {
  for (const base of candidates(url)) {
    const gzMs = IX_PATH.test(base) ? IX_TIMEOUT : (MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : (SMALL_PATH.test(base) ? GZ_TIMEOUT_SMALL : GZ_TIMEOUT));
    if (PLAIN_ONLY.test(base) || NO_GZ.has(base)) {
      const p = await fetchText(base + (bust ? '?v=' + bust : ''), MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : PLAIN_TIMEOUT, false);
      if (p.text != null) { try { return JSON.parse(p.text); } catch (e) {} }
      continue;
    }
    const g = await fetchText(base + '.gz' + (bust ? '?v=' + bust : ''), gzMs, true);
    if (g.text != null) { try { return JSON.parse(g.text); } catch (e) {} }
    if (g.status === 404 || g.status === 410) {
      NO_GZ.add(base);
      const p = await fetchText(base + (bust ? '?v=' + bust : ''), PLAIN_TIMEOUT, false);
      if (p.text != null) { try { return JSON.parse(p.text); } catch (e) {} }
      continue; // المصدر التالي
    }
    // مهلة/بطء: لا سقوط للعادي (٤٠٤ مضمون لشظايا meta/work) ولا مصدر
    // ثانٍ يضاعف الطلبات المعلقة؛ إعادة gz واحدة في loadJSON تكفي.
    return null;
  }
  return null;
}

export async function loadJSONPlain(url, bust) {
  for (const base of candidates(url)) {
    const res = await fetchText(base + (bust ? '?v=' + bust : ''), MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : PLAIN_TIMEOUT, false);
    if (res.text != null) { try { return JSON.parse(res.text); } catch (e) {} }
  }
  return null;
}

export function loadJSON(url, bust, prio) {
  const ck = url + (bust ? '#' + bust : '');
  if (cache.has(ck)) return cache.get(ck);
  const p = queued(prio || (LOW_PATH.test(url) ? 'low' : 'high'), async () => {
    let v = await attemptOnce(url, bust);
    if (v == null) { await new Promise(r => setTimeout(r, 700)); v = await attemptOnce(url, bust); }
    return v;
  }).then(v => { if (v == null) cache.delete(ck); return v; });
  cache.set(ck, p);
  return p;
}

export function loadJSONQuick(url, ms) {
  const wait = ms || 20000;
  return queued('high', async () => {
    for (const base of candidates(url)) {
      const g = await fetchText(base + '.gz', wait, true);
      if (g.text != null) { try { return JSON.parse(g.text); } catch (e) {} }
    }
    return null;
  });
}

export const supportsGzip = typeof DecompressionStream !== 'undefined';
