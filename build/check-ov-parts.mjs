// حاجز شظايا الكلمات الشائعة (_ov): كل شظية أساسية بتشاور على أجزاء (_ov) لازم تكون موجودة.
// السبب: لو جزء ناقص على الموقع، العدّاد بيرجع لسقف الأساسي (٢٠٠) بدل الرقم الحقيقي،
// والعطل بيبان كأنه «صفر نتائج» أو رقم صغير — من غير أي خطأ في البناء.
// الاستخدام: node build/check-ov-parts.mjs [--dir search/idx] [--fail-empty]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const DIR = path.resolve(ROOT, arg('--dir', 'search/idx'));
const failEmpty = process.argv.includes('--fail-empty');

if (!fs.existsSync(DIR)) {
  // الريبو الرئيسي مالوش search/idx (الفهرس بيتنشر على موقع البيانات) — نتخطى بهدوء
  console.log(`ov check: مفيش ${DIR} — تخطي`);
  process.exit(0);
}
const files = fs.readdirSync(DIR);
const bases = files.filter(f => f.endsWith('.json') && !f.includes('_ov'));
const ovs = new Set(files.filter(f => f.includes('_ov') && f.endsWith('.json')));

const referenced = new Set();
const missing = [];
const emptyParts = [];
let tokensWithParts = 0;
let tokensTotal = 0;

for (const f of bases) {
  let obj;
  try { obj = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); }
  catch (e) { missing.push(`${f} (JSON غير مقروء)`); continue; }
  const shardKey = f.slice(0, -5);
  for (const tok of Object.keys(obj)) {
    const post = obj[tok];
    if (!post || typeof post !== 'object') continue;
    tokensTotal++;
    const p = post.p;
    if (!Array.isArray(p) || !p.length) continue;
    tokensWithParts++;
    for (const n of p) {
      const name = `${shardKey}_ov${n}.json`;
      referenced.add(name);
      if (!ovs.has(name)) missing.push(name);
    }
  }
}

for (const name of ovs) {
  if (!referenced.has(name)) continue;
  const st = fs.statSync(path.join(DIR, name));
  if (st.size < 3) emptyParts.push(name);
}

const orphans = [...ovs].filter(n => !referenced.has(n));
const problems = [];
if (missing.length) problems.push(`أجزاء مفقودة: ${missing.length} (مثال ${missing.slice(0, 3).join(', ')})`);
if (emptyParts.length) problems.push(`أجزاء فاضية: ${emptyParts.length} (مثال ${emptyParts[0]})`);
if (failEmpty && !ovs.size) problems.push('مفيش أي جزء _ov — الفهرس ناقص');

console.log(`ov check: ${bases.length} شظية أساسية · ${tokensTotal} كلمة · ${tokensWithParts} كلمة بأجزاء · ${ovs.size} جزء _ov على الديسك · ${referenced.size} مطلوب`);
if (orphans.length) console.warn(`OV ORPHANS: ${orphans.length} جزء مش مذكور في أي أساسي (مش خطأ، بس زيادة)`);
if (problems.length) {
  console.error('OV CHECK FAILED: ' + problems.join(' | '));
  process.exit(1);
}
console.log('ov check ok');
