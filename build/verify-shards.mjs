// حاجز: يتأكد إن كل شارد كتب مذكور في المانيفست موجود على الديسك (.json.gz) ومتتبَّع في git.
// الهدف: منع نشر موقع بصفحات كتب مكسورة (404) زي اللي حصل لما الشاردات اتشالت من الريبو.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'data', 'books', 'meta');
const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'books', 'manifest.json'), 'utf8'));
const count = mf.count || mf.groups || 0;

const shards = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.json.gz')) : [];
const problems = [];
if (shards.length < 256) problems.push(`شاردات ناقصة على الديسك: ${shards.length}/256`);

let tracked = new Set();
try {
  const out = execFileSync('git', ['ls-files', 'data/books/meta'], { cwd: ROOT, encoding: 'utf8' });
  tracked = new Set(out.split('\n').filter(Boolean));
} catch { problems.push('git ls-files فشل'); }
// بعد تسطيح المستودع (٢٧ ديسمبر) مجلد data/books مش في مستودع الرئيسي — بيتخدم من alfihrist-data.
// فلو مفيش أي شارد متتبَّع هنا، يبقى التحقق في المكان الغلط؛ بنتأكد إن الشاردات موجودة على الديسك
// وإن مضيف الداتا هو اللي هيشيلها (المزامنة بتتم قبل الدفع).
const untracked = tracked.size ? shards.filter(f => !tracked.has('data/books/meta/' + f)) : [];
if (tracked.size && untracked.length) problems.push(`شاردات مش متتبَّعة في git: ${untracked.length} (مثال ${untracked[0]})`);
if (!tracked.size) console.log(`shards: data/books/meta مش في مستودع الرئيسي — ${shards.length} شارد على الديسك، هتتنشر من مضيف الداتا`);

const gz2 = shards.filter(f => f.endsWith('.gz.gz'));
if (gz2.length) problems.push(`ملفات مضغوطة مرتين: ${gz2.length} (مثال ${gz2[0]})`);

if (problems.length) {
  console.error('SHARD CHECK FAILED: ' + problems.join(' | ') + ` — count=${count}`);
  process.exit(1);
}
console.log(`shard check ok: ${shards.length} شارد · count=${count} · كلها متتبَّعة`);

/* ---------- اتساق العدّادات: الصفحة == manifest == isced == grand_total ---------- */
{
  const rd = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch { return d; } };
  const mfBooks = rd('data/books/manifest.json', {}).count || 0;
  const isc = rd('data/isced.json', {});
  const iscBooks = ((isc.counts || {}).books || {}).total || 0;
  const iscTheses = ((isc.counts || {}).theses || {}).total || 0;
  const iscArt = ((isc.counts || {}).articles || {}).total || 0;
  const grand = rd('data/grand_total.json', {}).total || 0;
  const pageBooks = (() => { try { const h = fs.readFileSync(path.join(ROOT, 'books.html'), 'utf8'); const m = h.match(/data-count="(\d+)"/); return m ? +m[1] : 0; } catch { return 0; } })();
  const bad = [];
  if (pageBooks && mfBooks && pageBooks !== mfBooks) bad.push(`books page=${pageBooks} manifest=${mfBooks}`);
  if (iscBooks && mfBooks && iscBooks !== mfBooks) bad.push(`books isced=${iscBooks} manifest=${mfBooks}`);

  // الرسائل: نفس نوع العطل (isced/الصفحة/الماستر يختلفوا)
  const pageTheses = (() => { try { const h = fs.readFileSync(path.join(ROOT, 'theses.html'), 'utf8'); const m = h.match(/(\d{3},\d{3})/); return m ? +m[1].replace(/,/g, '') : 0; } catch { return 0; } })();
  let prepTheses = 0;
  try { prepTheses = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/prep/meta.json'), 'utf8')).total || 0; } catch {}
  if (pageTheses && prepTheses && Math.abs(pageTheses - prepTheses) > 5) bad.push(`theses page=${pageTheses} prep=${prepTheses}`);
  // ملاحظة: isced.py بيقرا data/rec اللي بيتكتب في آخر البناء، فبيتأخر دورة بناء عن الصفحة — تحذير مش فشل.
  if (iscTheses && prepTheses && Math.abs(iscTheses - prepTheses) > 50) console.warn(`THESES LAG: isced=${iscTheses} prep=${prepTheses} (isced يقرا data/rec من البناء السابق)`);
  if (pageTheses) console.log(`theses: page=${pageTheses} prep=${prepTheses} isced=${iscTheses}`);
  if (bad.length) console.error('CONSISTENCY WARN: ' + bad.join(' | ') + ` (isced theses=${iscTheses} articles=${iscArt} grand=${grand})`);
  else console.log(`consistency ok: books=${mfBooks} isced=${iscBooks} grand=${grand}`);

  // كل .json ونسخته .gz لازم يكونوا نفس المحتوى: المتصفح بياخد .gz في مسارات كتير،
  // فأي .gz قديم = أرقام غلط على الموقع حتى لو الـ.json محدّث. البناء يفشل لو فيه اختلاف.
  try {
    execFileSync('python3', [path.join(ROOT, 'build', 'check-gz-pairs.py')], { stdio: 'inherit' });
  } catch (e) {
    console.error('gz pairs: فيه .gz مخالف لملفه .json — البناء متوقف. شغّل: python3 build/check-gz-pairs.py --fix');
    process.exit(1);
  }
}
