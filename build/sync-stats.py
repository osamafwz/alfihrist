#!/usr/bin/env python3
# مزامنة كل رقم معروض في الصفحات الثابتة من مصدر واحد: data/stats.json
# (+ data/isced.json لبطاقات ISCED). يُشغَّل بعد البناء وقبل النشر (postbuild).
# التعريف المعتمد: grand_total = رسائل + كتب + مقالات + براءات.
# المجلات حاويات (المقال جواها) فلا تدخل في الإجمالي، ولها سطرها الخاص.
# البراءات خارج تصنيف ISCED؛ وباقي الفرق بين الإجمالي وعالم التصنيف
# هو سجلات أُضيفت بعد آخر تشغيل تصنيف (stats.isced.pending).
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) > 1 and sys.argv[1] == '--root':
    ROOT = os.path.abspath(sys.argv[2])

def load(p, fb=None):
    try:
        return json.load(open(os.path.join(ROOT, p), encoding='utf-8'))
    except Exception:
        return fb

STATS = load('data/stats.json')
if not STATS:
    print('FAIL: data/stats.json مش موجود أو تالف — المزامنة متوقفة')
    sys.exit(1)
ISCED = load('data/isced.json', {})

def fmt(v):
    return format(int(v or 0), ',d')

G = fmt(STATS['grand_total'])
F = {k: fmt(STATS.get(k)) for k in
     ('theses', 'books', 'articles', 'patents', 'magazines',
      'universities', 'repositories', 'fields')}
LANG = STATS.get('languages') or {}
F['lang_ar'], F['lang_en'] = fmt(LANG.get('ar')), fmt(LANG.get('en'))
F['books_pdf'] = fmt(STATS.get('books_with_pdf'))
F['art_pdf'] = fmt(STATS.get('articles_with_pdf'))
F['updated'] = str(STATS.get('updated') or '')

# بطاقات ISCED العامة من data/isced.json (نفس حساب home.mjs)
def broad_count(code):
    n = 0
    for fam in ('theses', 'books', 'articles'):
        by = ((ISCED.get('counts') or {}).get(fam) or {}).get('by_code') or {}
        n += sum(v for c, v in by.items() if c and c.startswith(code))
    return n

def unc_count():
    n = 0
    for fam in ('theses', 'books', 'articles'):
        by = ((ISCED.get('counts') or {}).get(fam) or {}).get('by_code') or {}
        n += by.get('', 0)
    return n

NUM = r'[\d,]+'
# (نمط فيه مجموعة واحدة للرقم, القيمة الصحيحة)
RULES = [
    # الإجمالي في كل مواضعه المعروفة
    (r'فهرس (%s) سجل من مستودعات' % NUM, G),
    (r'فهرس (%s) سجلًا في الفهرس' % NUM, G),
    (r'(%s) سجلًا في الفهرس\.' % NUM, G),
    (r'ابحث في (%s) سجل علمي' % NUM, G),
    (r'كل السجلات \((%s)\)' % NUM, G),
    (r'(%s) سجل في 5 عائلات' % NUM, G),
    (r'<div class="sc sc-total"><div class="n">(%s)</div>' % NUM, G),
    # وصف meta في الرئيسية: العائلات الخمس
    (r'(%s) رسالة جامعية و[\d,]+ مقالة علمية' % NUM, F['theses']),
    (r'رسالة جامعية و(%s) مقالة علمية' % NUM, F['articles']),
    (r'مقالة علمية و(%s) كتابًا' % NUM, F['books']),
    (r'كتابًا و(%s) براءة اختراع' % NUM, F['patents']),
    (r'براءة اختراع و(%s) مجلة' % NUM, F['magazines']),
    # هيرو الرئيسية وبطاقات العائلات (data-el / fam-card)
    (r'data-el="home\.stat\.theses\.n"[^>]*>(%s)<' % NUM, F['theses']),
    (r'data-el="home\.stat\.books\.n"[^>]*>(%s)<' % NUM, F['books']),
    (r'data-el="home\.stat\.articles\.n"[^>]*>(%s)<' % NUM, F['articles']),
    (r'data-el="home\.stat\.mags\.n"[^>]*>(%s)<' % NUM, F['magazines']),
    (r'data-el="home\.stat\.patents\.n"[^>]*>(%s)<' % NUM, F['patents']),
    (r'href="theses\.html">\s*<span class="fam-ic">.*?<span class="fam-num">(%s)</span>' % NUM, F['theses']),
    (r'href="articles\.html">\s*<span class="fam-ic">.*?<span class="fam-num">(%s)</span>' % NUM, F['articles']),
    (r'href="books\.html">\s*<span class="fam-ic">.*?<span class="fam-num">(%s)</span>' % NUM, F['books']),
    (r'href="magazines\.html">\s*<span class="fam-ic">.*?<span class="fam-num">(%s)</span>' % NUM, F['magazines']),
    (r'href="patents\.html">\s*<span class="fam-ic">.*?<span class="fam-num">(%s)</span>' % NUM, F['patents']),
    (r'<span class="fam-sub">من (%s) جامعة</span>' % NUM, F['universities']),
    (r'<span class="fam-sub">(%s) دورية</span>' % NUM, F['magazines']),
    (r'<span class="fam-sub">(%s) بملف مباشر</span>' % NUM, F['books_pdf']),
    # بلوك الفوتر الإحصائي وشريط الفوتر السفلي
    (r'<div class="fb-s"><b>(%s)</b><span>جامعة</span>' % NUM, F['universities']),
    (r'<div class="fb-s"><b>(%s)</b><span>مستودعًا</span>' % NUM, F['repositories']),
    (r'<div class="fb-s"><b>(%s)</b><span>مجالًا</span>' % NUM, F['fields']),
    (r'(%s) جامعة · [\d,]+ مستودعًا · [\d,]+ مجالًا · آخر تحديث' % NUM, F['universities']),
    (r'جامعة · (%s) مستودعًا · [\d,]+ مجالًا · آخر تحديث' % NUM, F['repositories']),
    (r'مستودعًا · (%s) مجالًا · آخر تحديث' % NUM, F['fields']),
    # صفحات الأقسام: سطر meta
    (r'<div class="meta"><span><b>(%s)</b> سجل</span><span><b>[\d,]+</b> جامعة</span>' % NUM, F['theses']),
    (r'<div class="meta"><span><b>[\d,]+</b> سجل</span><span><b>(%s)</b> جامعة</span>' % NUM, F['universities']),
    (r'<span><b>(%s)</b> مستودعًا</span>' % NUM, F['repositories']),
    (r'<span><b>(%s)</b> بالعربية</span>' % NUM, F['lang_ar']),
    (r'<div class="meta"><span><b>(%s)</b> سجل</span><span><b>[\d,]+</b> مكتبة' % NUM, F['books']),
    (r'<span><b>(%s)</b> بملف مباشر</span>' % NUM, F['books_pdf']),
    (r'<div class="meta"><span><b>(%s)</b> مقالة</span>' % NUM, F['articles']),
    (r'<span><b>(%s)</b> مجلة</span>' % NUM, F['magazines']),
    (r'<span><b>(%s)</b> برابط PDF</span>' % NUM, F['art_pdf']),
    (r'<div class="meta"><span><b>(%s)</b> براءة</span>' % NUM, F['patents']),
    # عن الفهرست
    (r'فهرس مفتوح لـ(%s) رسالة جامعية من [\d,]+ جامعة' % NUM, F['theses']),
    (r'رسالة جامعية من (%s) جامعة' % NUM, F['universities']),
    (r'(%s) سجل رسالة جامعية \(ماجستير' % NUM, F['theses']),
    (r'جامعة عربية، (%s) بالعربية و[\d,]+ بالإنجليزية' % NUM, F['lang_ar']),
    (r'بالعربية و(%s) بالإنجليزية' % NUM, F['lang_en']),
    # أُضيف اليوم (من stats.added_today إن وُجد)
]
if STATS.get('added_today'):
    RULES.append((r'<b>(%s)</b> سجلًا مضافًا اليوم' % NUM, fmt(STATS['added_today'])))

COMPILED = [(re.compile(p, re.S), v) for p, v in RULES]
DATE_RE = re.compile(r'(آخر تحديث )[\d-]+')
ISCED_CARD_RE = re.compile(
    r'(<a class="cc" href="isced/(\d\d|unc)\.html">.*?<span class="cn2"><b>)([\d,]+)(</b>)', re.S)
APPLE_RE = re.compile(r'<link rel="apple-touch-icon"[^>]*>\n?')

# صياغة صادقة بدل وعد «ملف كل سجل» (قرار صياغة لأسامة — انظر BUNDLE.md):
# الكتب بملف مباشر 97.8% والمقالات بـPDF 76.5% فقط.
CLAIM_OLD = 'مع رابط مباشر لملف كل سجل من مصدره'
CLAIM_NEW = 'مع رابط مباشر إلى الملف أو صفحة السجل عند مصدره كلما توفّر'

SKIP = {'admin.html', 'print.html'}

def targets():
    out = []
    for name in sorted(os.listdir(ROOT)):
        if name.endswith('.html') and name not in SKIP and not name.startswith('preview'):
            out.append(name)
    isced_dir = os.path.join(ROOT, 'isced')
    if os.path.isdir(isced_dir):
        for name in sorted(os.listdir(isced_dir)):
            if name.endswith('.html'):
                out.append(os.path.join('isced', name))
    return out

def sync(rel):
    path = os.path.join(ROOT, rel)
    s = open(path, encoding='utf-8').read()
    o = s
    for pat, val in COMPILED:
        if not val or val == '0':
            continue
        s = pat.sub(lambda m: m.group(0).replace(m.group(1), val, 1), s)
    if F['updated']:
        s = DATE_RE.sub(r'\g<1>' + F['updated'], s)
    def card(m):
        code = m.group(2)
        val = fmt(unc_count()) if code == 'unc' else fmt(broad_count(code))
        return m.group(1) + val + m.group(4)
    s = ISCED_CARD_RE.sub(card, s)
    # أيقونة apple مكررة: نبقي الأولى (assets/pwa/icon-192.png) ونحذف الباقي
    seen = [False]
    def apple(m):
        if seen[0]:
            return ''
        seen[0] = True
        return m.group(0)
    s = APPLE_RE.sub(apple, s)
    s = s.replace('© الفهرست — الفهرست', '© الفهرست')
    # صياغة وعد الملف قرار معلّق لأسامة — لا تُغيَّر هنا
    if os.path.basename(rel) == '404.html':
        if 'name="robots"' not in s:
            s = s.replace('<meta name="description"',
                          '<meta name="robots" content="noindex">\n<meta name="description"', 1)
        s = re.sub(r'<link rel="canonical"[^>]*>\n?', '', s, count=1)
    if s != o:
        open(path, 'w', encoding='utf-8').write(s)
        return True
    return False

if __name__ == '__main__':
    changed = [rel for rel in targets() if sync(rel)]
    print('sync-stats: %d صفحة اتزامنت من data/stats.json (الإجمالي %s)' % (len(changed), G))
    for rel in changed:
        print('  ', rel)
