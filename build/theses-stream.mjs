// قارئ streaming لماستر الرسائل: بيقرأ data/theses.json.gz على دفعات
// وبيسلّم كل سجل لوحده، بدل ما يحمّل الملف كله في الرام مرة واحدة.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { StringDecoder } from 'node:string_decoder';

// بيقرأ الماستر سجل ورا سجل. onRecord(rec) لكل سجل، و onMeta(meta) مرة واحدة.
export async function streamTheses(file, onRecord, onMeta) {
  const stream = fs.createReadStream(file, { highWaterMark: 1 << 16 }).pipe(zlib.createGunzip());
  const dec = new StringDecoder('utf8');
  let buf = '';
  let inArray = false;   // احنا جوه مصفوفة records دلوقتي
  let seen = false;      // لقينا مصفوفة records خالص
  let metaDone = false;

  const feed = chunk => { buf += dec.write(chunk); };

  const pump = async () => {
    for await (const chunk of stream) {
      feed(chunk);
      drain();
      // لو الدفعة لسه كبيرة (سجل ضخم)، نستمر في الاستهلاك بدون انتظار
      if (buf.length > (1 << 22)) await new Promise(r => setImmediate(r));
    }
    buf += dec.end();
    drain();
    if (!seen) throw new Error('records[] not found in ' + file);
    if (buf.trim().replace(/^[,\s]*/, '').replace(/[\]\}\s,]*$/, '') !== '') {
      throw new Error('unparsed trailing data: ' + buf.slice(0, 80));
    }
  };

  function drain() {
    for (;;) {
      if (!inArray) {
        if (seen) return;
        const i = buf.indexOf('"records"');
        if (i < 0) { if (buf.length > (1 << 20)) buf = buf.slice(-64); return; }
        const j = buf.indexOf('[', i);
        if (j < 0) return;
        // meta بيسبق records دايمًا: نستخرجه لو لسه
        if (!metaDone && onMeta) {
          const mi = buf.indexOf('"meta"');
          if (mi >= 0 && mi < j) {
            const mb = buf.indexOf('{', mi);
            if (mb >= 0) {
              const end = scanObject(buf, mb);
              if (end > 0) { try { onMeta(JSON.parse(buf.slice(mb, end + 1))); } catch (e) {} metaDone = true; }
            }
          }
        }
        buf = buf.slice(j + 1);
        inArray = true; seen = true;
      }
      // نتجاوز الفراغات والفواصل
      let k = 0;
      while (k < buf.length && (buf[k] === ',' || buf[k] === ' ' || buf[k] === '\n' || buf[k] === '\r' || buf[k] === '\t')) k++;
      if (k) buf = buf.slice(k);
      if (!buf.length) return;
      if (buf[0] === ']') { buf = buf.slice(1); inArray = false; return; }
      if (buf[0] !== '{') {
        // مش متوقع — لو الدفعة ناقصة نستنى، وإلا نفشل
        return;
      }
      const end = scanObject(buf, 0);
      if (end < 0) return; // السجل لسه ماكتملش
      const raw = buf.slice(0, end + 1);
      buf = buf.slice(end + 1);
      const rec = JSON.parse(raw);
      // سنة خارج 1900–2026 = غير محددة (قرار المالك): السجل يفضل، السنة تتشال من الفلتر والكارت.
      const y = Number(rec.year);
      if (!Number.isFinite(y) || y < 1900 || y > 2026) rec.year = 0;
      onRecord(rec);
    }
  }

  await pump();
}

// بيرجع فهرس آخر } للسجل اللي بيبدأ عند from، أو -1 لو لسه ماكتملش
function scanObject(s, from) {
  let depth = 0, inStr = false, esc = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// تحميل كامل (متوافق مع الكود القديم) — بيبني نفس المصفوفة لكن بدون قراءة الملف كله مرة واحدة
export async function loadTheses(file) {
  const records = [];
  let meta = null;
  await streamTheses(file, r => records.push(r), m => { meta = m; });
  return { meta, records };
}
