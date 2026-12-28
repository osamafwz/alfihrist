#!/usr/bin/env python3
# بوابة نشر: أي رقم معروض مخالف لـ data/stats.json يوقف النشر بصوت عالٍ.
# التعريف: grand_total = رسائل + كتب + مقالات + براءات (المجلات حاويات، خارج الجمع).
# عالم ISCED = مصنّف + غير مصنّف (رسائل+كتب+مقالات فقط)؛
# grand_total = عالم ISCED + براءات (خارج التصنيف) + pending (أُضيف بعد آخر تصنيف).
import importlib.util, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if len(sys.argv) > 1 and sys.argv[1] == '--root':
    ROOT = os.path.abspath(sys.argv[2])
    HERE = os.path.join(ROOT, 'build')

spec = importlib.util.spec_from_file_location('sync_stats', os.path.join(HERE, 'sync-stats.py'))
sync = importlib.util.module_from_spec(spec)
sys.argv = [sys.argv[0], '--root', ROOT]
spec.loader.exec_module(sync)

STATS, ISCED = sync.STATS, sync.ISCED
fails, warns = [], []

def chk(cond, msg):
    if not cond:
        fails.append(msg)

fam = {k: int(STATS.get(k) or 0) for k in ('theses', 'books', 'articles', 'patents')}
grand = int(STATS.get('grand_total') or 0)
chk(sum(fam.values()) == grand,
    'مجموع العائلات (بلا مجلات) %s != grand_total %s' % (format(sum(fam.values()), ',d'), format(grand, ',d')))
chk(int(STATS.get('total') or 0) == fam['theses'], 'stats.total != stats.theses')
lang = STATS.get('languages') or {}
chk(sum(int(v or 0) for v in lang.values()) == fam['theses'],
    'مجموع لغات الرسائل %s != الرسائل %s' % (sum(int(v or 0) for v in lang.values()), fam['theses']))
for k, cap in (('books_with_pdf', fam['books']), ('articles_with_pdf', fam['articles']),
               ('patents_with_doc', fam['patents'])):
    if STATS.get(k) is not None:
        chk(0 < int(STATS[k]) <= cap, '%s=%s خارج حد عائلته %s' % (k, STATS[k], cap))

# مطابقة ISCED: من data/isced.json نفسه، ولازم stats.isced يعكسها
counts = (ISCED or {}).get('counts') or {}
if counts:
    universe = sum(int((counts.get(f) or {}).get('total') or 0) for f in ('theses', 'books', 'articles'))
    classified = sum(int((counts.get(f) or {}).get('classified') or 0) for f in ('theses', 'books', 'articles'))
    unc = sync.unc_count()
    chk(classified + unc == universe,
        'ISCED: مصنّف %s + غير مصنّف %s != عالم التصنيف %s' % (classified, unc, universe))
    pending = grand - fam['patents'] - universe
    chk(pending >= 0, 'ISCED: عالم التصنيف أكبر من (الإجمالي - البراءات) بفرق %s' % (-pending))
    for f in ('theses', 'books', 'articles'):
        t = int((counts.get(f) or {}).get('total') or 0)
        chk(t <= fam[f], 'ISCED %s=%s أكبر من عائلته في stats %s' % (f, t, fam[f]))
    blk = STATS.get('isced')
    chk(isinstance(blk, dict), 'stats.json بلا كتلة isced — المطابقة غير موثقة في المصدر الواحد')
    if isinstance(blk, dict):
        for key, want in (('classified', classified), ('unclassified', unc),
                          ('universe', universe), ('patents_excluded', fam['patents']),
                          ('pending', pending)):
            chk(int(blk.get(key) or -1) == want,
                'stats.isced.%s=%s والمحسوب من isced.json %s' % (key, blk.get(key), want))
else:
    warns.append('data/isced.json غير متاح — مطابقة ISCED لم تُفحص')

# كل رقم معروض في سياق معروف لازم يساوي المصدر
for rel in sync.targets():
    path = os.path.join(ROOT, rel)
    s = open(path, encoding='utf-8').read()
    for pat, val in sync.COMPILED:
        if not val or val == '0':
            continue
        for m in pat.finditer(s):
            if m.group(1) != val:
                fails.append('%s: رقم معروض %s والمطلوب %s  [%s]' %
                             (rel, m.group(1), val, m.group(0)[:70].replace('\n', ' ')))
    for m in sync.ISCED_CARD_RE.finditer(s):
        code = m.group(2)
        want = sync.fmt(sync.unc_count()) if code == 'unc' else sync.fmt(sync.broad_count(code))
        if m.group(3) != want:
            fails.append('%s: بطاقة ISCED %s معروض %s والمطلوب %s' % (rel, code, m.group(3), want))
    n_apple = len(sync.APPLE_RE.findall(s))
    chk(n_apple <= 1, '%s: apple-touch-icon مكرر %d مرات' % (rel, n_apple))
    chk('© الفهرست — الفهرست' not in s, '%s: «© الفهرست — الفهرست» مكررة' % rel)
    if os.path.basename(rel) == '404.html':
        chk('name="robots" content="noindex"' in s, '404.html: بلا noindex')
    # حماية عدّاد كلاودفلير: الرئيسية لازم تفضل بالتوكن الجديد
    if rel == 'index.html':
        chk('9fd57f338b1b45b494280feaf9ad9aae' in s,
            'index.html: توكن العداد الجديد مش موجود (اترجع؟)')

for w in warns:
    print('WARN:', w)
if fails:
    print('FAIL: %d مخالفة أرقام — النشر ممنوع لحد ما تتزامن:' % len(fails))
    for f in fails:
        print('  ✗', f)
    sys.exit(1)
print('OK: كل الأرقام المعروضة مطابقة لـ data/stats.json '
      '(الإجمالي %s = رسائل+كتب+مقالات+براءات، المجلات %s خارج الجمع)'
      % (format(grand, ',d'), format(int(STATS.get('magazines') or 0), ',d')))
