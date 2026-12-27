// تحميل سجلات الرسائل من ملف المرحلة الأولى (data/prep/recs.jsonl.gz)
// بيعيد نفس شكل السجل الخام اللي build.mjs متوقعه، فباقي البناء ما بيتغيرش.
// الذاكرة أقل لأن الملف مشيلش غير الحقول اللي الصفحات محتاجاها.
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';

export async function loadPrep(file) {
  const meta = JSON.parse(fs.readFileSync(file.replace(/recs\.jsonl\.gz$/, 'meta.json'), 'utf8'));
  const dict = meta.dict || [];
  const rows = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(file).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });
  // تدوير النصوص المتكررة (جامعة/كلية/مصدر/تخصص/درجة/لغة/بلد) عشان آلاف السجلات تشاور على نفس النص.
  const pool = new Map();
  const S = v => { if (!v) return ''; let x = pool.get(v); if (x === undefined) { x = v; pool.set(v, x); } return x; };
  for await (const line of rl) {
    if (!line) continue;
    const a = JSON.parse(line);
    rows.push({
      id: a[0],
      title: a[1],
      title_en: a[2],
      author: a[3],
      year: a[4] || 0,
      degree: a[5] >= 0 ? S(dict[a[5]]) : '',
      language: a[6] >= 0 ? S(dict[a[6]]) : '',
      university: a[7] >= 0 ? S(dict[a[7]]) : '',
      college: S(a[8] || ''),
      source: a[10] >= 0 ? S(dict[a[10]]) : '',
      topic: a[11] >= 0 ? S(dict[a[11]]) : '',
      url: a[12] || '',
      download: a[13] || '',
      subjects: Array.isArray(a[16]) ? a[16].join(' · ') : String(a[16] || ''),
      supervisors: Array.isArray(a[17]) ? a[17].join('، ') : String(a[17] || ''),
      abstract: a[18] ? Buffer.from(String(a[18]).slice(0, 240), 'utf8').toString() : '',
      handle: a[19] || '',
      linkStatus: a[20] ? 'dead' : '',
    });
  }
  return { records: rows, meta };
}
