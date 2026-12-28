// تحميل JSON مضغوط من غير سيرفر: نجيب الملف .gz ونفكّه بـ DecompressionStream.
// لو المتصفح مش بيدعم الفك أو الملف المضغوط مش موجود، بنرجع للملف العادي.
const cache = new Map();
const GZ_TIMEOUT = 9000;   // الملفات الكبيرة: الشظايا الباردة بتاخد ١٠-١٢ ثانية
const GZ_TIMEOUT_SMALL = 3000;   // ملفات صغيرة (isced/manifest/counts): لو المضغوط اتأخر نروح للعادي فورًا
const SMALL_PATH = /(isced\/|manifest|counts|taxonomy|facets|isced\.json)/;
// مانيفست البحث: مصدره مضيف البيانات بس، ومهلته ١٠ ث (كان ٣ فكان بيسقط ويرجع لنسخة الرئيسي القديمة)
const MANIFEST_PATH = /(^|\/)search\/manifest\.json$/;
const MANIFEST_TIMEOUT = 10000;
const PLAIN_TIMEOUT = 9000;
const TOTAL_DEADLINE = 10000;   // سقف كلي للطلب الصغير
// شظايا البحث الكبيرة (مثال حقيقي: 6.3MB = 10.4 ثانية) لازم مهلة أوسع،
// وإلا الطلب بيتقتل ويرجع «صفر نتائج» بدل النتائج.
const BIG_PATH = /(^|\/)idx\/|\/search\/|cards\/|data\/art\/f\/|data\/(books|art)\/ix\//;   // ملفات الفلاتر (سنة/مجلة) بتبقى ميجا+
// شظية «ال» في فهرس الكتب ١٢ ميجا مضغوطة: بحث معرّف («النحو») لازم يقراها
// هي نفسها، وتخطيها للصورة المجردة غيّر معنى المطابقة. مهلة جلب وفك
// أوسع لها، والنتيجة في كاش الجلسة فتتقرا مرة واحدة لكل زيارة.
const IX_PATH = /data\/(books|art)\/ix\//;
const IX_TIMEOUT = 30000;
const TOTAL_DEADLINE_BIG = 45000;

function withTimeout(p, ms, onTimeout) {
  return new Promise(resolve => {
    let done = false;
    const tm = setTimeout(() => {
      if (done) return;
      done = true;
      try { onTimeout && onTimeout(); } catch (e) {}
      resolve(null);
    }, ms);
    p.then(v => { if (!done) { done = true; clearTimeout(tm); resolve(v); } },
           () => { if (!done) { done = true; clearTimeout(tm); resolve(null); } });
  });
}

async function fetchRes(url, ms) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const req = fetch(url, ctl ? { signal: ctl.signal } : undefined)
    .then(r => (r || null)).catch(() => null);
  return withTimeout(req, ms, () => { try { ctl && ctl.abort(); } catch (e) {} });
}

async function fetchBytes(url, ms) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const req = fetch(url, ctl ? { signal: ctl.signal } : undefined)
    .then(r => (r && r.ok ? r : null)).catch(() => null);
  return withTimeout(req, ms, () => { try { ctl && ctl.abort(); } catch (e) {} });
}

async function gunzip(res, ms) {
  if (typeof DecompressionStream === 'undefined' || !res.body) return null;
  try {
    const ds = new DecompressionStream('gzip');
    const stream = res.body.pipeThrough(ds);
    return await withTimeout(new Response(stream).text(), ms || GZ_TIMEOUT, () => {
      // إلغاء آمن: لو الجسم اتقفل خلاص، cancel بترفض بوعد مرفوض وده كان بيطلّع TypeError في الكونسول
      try { if (res.body && !res.body.locked) { const cp = res.body.cancel(); if (cp && cp.catch) cp.catch(() => {}); } } catch (e) {}
    });
  } catch (e) { return null; }
}

// شاردات المقالات (abs/meta/ix/f) بقت على موقع بيانات مستقل؛ أي مسار منها بيتحوّل تلقائيًا
const DATA_HOST = 'https://osamafwz.github.io/alfihrist-data/';
// كل مسارات فهرس البحث بقت على موقع البيانات: الموقع الرئيسي عنده نسخة قديمة
// (516,395 سجل / 8,069 شظية) بينما الصح 520,869 / 8,139، والكروت ٥١٩ ميجا مستحيل تتدفع في الريبو الرئيسي.
const MOVED = ['data/art/', 'data/books/', 'data/patents/', 'data/rec/', 'data/uni1/', 'data/uni/', 'data/isced/', 'search/'];
function candidates(url) {
  // مسار نسبي زي '../data/uni/x.json' (صفحات الجامعات) لازم يتطبَّع قبل مطابقة MOVED،
  // وإلا الطلب يروح للرئيسي ويرجع 404 ومفيش ملف هناك بعد التسطيح.
  const norm = String(url).replace(/^(\.\.?\/)+/, '');
  // مانيفست البحث من مضيف البيانات فقط: نسخة الرئيسي بتبقى قديمة وبتودّي الزائر على شظايا مش موجودة
  if (MANIFEST_PATH.test(norm)) return [DATA_HOST + norm];
  for (const m of MOVED) {
    if (norm.indexOf(m) === 0) return [DATA_HOST + norm, norm];
  }
  return [url];
}

// ملفات معروفة إنها مش منشورة مضغوطة: نطلبها عادية من الأول بدل ما نضرب 404 كل مرة
const PLAIN_ONLY = /(^|\/)data\/books\/ix\/manifest\.json$|(^|\/)data\/isced\.json$|(^|\/)data\/stats\.json$/;
const NO_GZ = new Set();   // مسارات رجّعت 404 مضغوط في نفس الجلسة

async function attemptOnce(url, bust) {
  for (const base of candidates(url)) {
      if (PLAIN_ONLY.test(base) || NO_GZ.has(base)) {
        try {
          const plain0 = await fetchBytes(base + (bust ? '?v=' + bust : ''), PLAIN_TIMEOUT);
          if (plain0) return JSON.parse(await plain0.text());
        } catch (e) { /* نكمل للطريق العادي */ }
      }
      let gzMissing = false;
      let gzSlow = false;   // طلب .gz علّق: منستناش إعادة، نروح للعادي فورًا
      try {
        const gzMs = IX_PATH.test(base) ? IX_TIMEOUT : (MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : (SMALL_PATH.test(base) ? GZ_TIMEOUT_SMALL : GZ_TIMEOUT));
        const gzRes = await fetchRes(base + '.gz' + (bust ? '?v=' + bust : ''), gzMs);
        if (!gzRes) gzSlow = true;
        if (gzRes && gzRes.ok) {
          const txt = await gunzip(gzRes, gzMs);
          if (txt != null) return JSON.parse(txt);
        } else if (gzRes && (gzRes.status === 404 || gzRes.status === 410)) {
          gzMissing = true;   // المضغوط مش موجود — منستناش إعادة، نروح للعادي فورًا
          NO_GZ.add(base);
        }
      } catch (e) { /* نكمل */ }
      // إعادة محاولة واحدة بعد مهلة قصيرة: أثناء نشر الصفحات بيرجع 404/503 لحظي،
      // ومن غير المحاولة دي الزائر بيشوف «صفر سجلات» بدل البيانات.
      try {
        if (gzMissing || gzSlow) throw new Error('gz skip');
        await new Promise(r => setTimeout(r, 1200));
        const gz2 = await fetchBytes(base + '.gz' + (bust ? '?v=' + bust : ''), IX_PATH.test(base) ? IX_TIMEOUT : GZ_TIMEOUT);
        if (gz2) {
          const txt2 = await gunzip(gz2, IX_PATH.test(base) ? IX_TIMEOUT : GZ_TIMEOUT);
          if (txt2 != null) return JSON.parse(txt2);
        }
      } catch (e) { /* نكمل */ }
      try {
        const plain = await fetchBytes(base + (bust ? '?v=' + bust : ''), MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : PLAIN_TIMEOUT);
        if (plain) return JSON.parse(await plain.text());
      } catch (e) { /* نكمل للمصدر التاني */ }
    }
  return null;
}

// بعض الملفات المضغوطة على الموقع بتطلع نسخة قديمة/ناقصة (manifest البحث: ٦٨ بايت بس).
// لما نكتشف إن المضغوط ناقص، بنجيب الملف العادي مباشرة من غير ما نعدّي على .gz تاني.
export async function loadJSONPlain(url, bust) {
  for (const base of candidates(url)) {
    try {
      const res = await fetchBytes(base + (bust ? '?v=' + bust : ''), MANIFEST_PATH.test(base) ? MANIFEST_TIMEOUT : PLAIN_TIMEOUT);
      if (res) return JSON.parse(await res.text());
    } catch (e) { /* نكمل */ }
  }
  return null;
}

export function loadJSON(url, bust) {
  // المفتاح = المسار بس. الـbust بيروح في اسم الطلب عشان المتصفح ما يستخدمش كاش قديم،
  // لكن الكاش بتاعنا بيفضل واحد لكل مسار — من غير كده كل زيارة بتنزّل 12 ميجا من جديد.
  const ck = url + (bust ? '#' + bust : '');   // مع bust المفتاح بيتغير، فبنضرب الكاش المحلي ونجيب نسخة جديدة
  if (cache.has(ck)) return cache.get(ck);
  const deadline = BIG_PATH.test(url) ? TOTAL_DEADLINE_BIG : TOTAL_DEADLINE;
  const p = withTimeout((async () => {
    let v = await attemptOnce(url, bust);
    // محاولة تانية كاملة قبل إعلان الفشل: أول محاولة بتضيع أثناء النشر أو على شبكة بطيئة،
    // وكانت النتيجة إن الصفحة تفضل فاضية تمامًا بدل ما تعيد المحاولة.
    if (v == null) { await new Promise(r => setTimeout(r, 1200)); v = await attemptOnce(url, bust); }
    return v;
  })(), deadline * 2 + 2000).then(v => { if (v == null) cache.delete(ck); return v; });
  cache.set(ck, p);
  return p;
}

// شظايا الكروت: طلب واحد بمهلة واسعة، من غير إعادة محاولة.
// الشظايا منشورة مضغوطة بس (الملف العادي مش موجود)، فالسقوط عليه كان بيضيّع وقت في 404.
export function loadJSONQuick(url, ms) {
  const wait = ms || 20000;
  return withTimeout((async () => {
    for (const base of candidates(url)) {
      const gzRes = await fetchRes(base + '.gz', wait);
      if (gzRes && gzRes.ok) {
        const txt = await gunzip(gzRes);
        if (txt != null) { try { return JSON.parse(txt); } catch (e) {} }
      }
    }
    return null;
  })(), wait + 2000);
}

export const supportsGzip = typeof DecompressionStream !== 'undefined';
