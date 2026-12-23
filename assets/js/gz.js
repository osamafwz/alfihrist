// تحميل JSON مضغوط من غير سيرفر: نجيب الملف .gz ونفكّه بـ DecompressionStream.
// لو المتصفح مش بيدعم الفك أو الملف المضغوط مش موجود، بنرجع للملف العادي.
const cache = new Map();

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) return null;
  return r;
}

async function gunzip(res) {
  if (typeof DecompressionStream === 'undefined' || !res.body) return null;
  const ds = new DecompressionStream('gzip');
  const stream = res.body.pipeThrough(ds);
  return new Response(stream).text();
}

export function loadJSON(url, bust) {
  // المفتاح = المسار بس. الـbust بيروح في اسم الطلب عشان المتصفح ما يستخدمش كاش قديم،
  // لكن الكاش بتاعنا بيفضل واحد لكل مسار — من غير كده كل زيارة بتنزّل 12 ميجا من جديد.
  const ck = url;
  if (cache.has(ck)) return cache.get(ck);
  const p = (async () => {
    try {
      const gz = await fetchBytes(url + '.gz' + (bust ? '?v=' + bust : ''));
      if (gz) {
        const txt = await gunzip(gz);
        if (txt != null) return JSON.parse(txt);
      }
    } catch (e) { /* نكمل للملف العادي */ }
    try {
      const plain = await fetchBytes(url + (bust ? '?v=' + bust : ''));
      if (!plain) return null;
      return JSON.parse(await plain.text());
    } catch (e) { return null; }
  })();
  cache.set(ck, p);
  return p;
}

export const supportsGzip = typeof DecompressionStream !== 'undefined';
