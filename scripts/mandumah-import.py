#!/usr/bin/env python3
"""تحويل فهرس رسائل بنك المعرفة (دار المنظومة) إلى سجلات الفهرست.

الاستخدام: python3 scripts/mandumah-import.py <csv> <out.json> [master]

- يرفض أي سجل ناقص حقلًا أساسيًا (العنوان، المؤلف، الجامعة، الكلية، السنة، الدرجة).
- لا يخترع أي حقل: لا مشرفين، لا موضوعات من المصدر، لا ملخص، لا ملف.
- يزيل المكرر مقابل الماستر (رابط السجل + بصمة العنوان/المؤلف/السنة) ومقابل الملف نفسه.
"""
import sys, csv, gzip, json, re, hashlib, collections

CORE = ['العنوان', 'المؤلف', 'الجامعة', 'الكلية', 'السنة', 'الدرجة']
AR = re.compile(r'[\u0600-\u06FF]')

def norm(s):
    s = str(s or '').strip()
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)      # تشكيل وتطويل
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا')
    s = s.replace('ى', 'ي').replace('ة', 'ه')
    s = re.sub(r'[^\w\u0600-\u06FF]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip().lower()

def key(*parts):
    return hashlib.blake2b(('|'.join(norm(p) for p in parts)).encode(), digest_size=16).hexdigest()

# خريطة الكليات إلى تصنيفات الفهرست الموجودة (بالكلمات المفتاحية لا بالتخمين الفردي)
TOPIC_RULES = [
    ('medicine', ['طب', 'صيدل', 'اسنان', 'أسنان', 'تمريض', 'صحه عامه', 'صحه', 'علاج طبيعي', 'علوم طبيه', 'مستشفيات', 'الاورام', 'اورام', 'سموم', 'تحاليل']),
    ('engineering', ['هندس', 'معمار', 'بترول', 'تعدين', 'مساحه']),
    ('education', ['تربيه', 'معلمين', 'رياض اطفال', 'مناهج', 'اصول تربيه']),
    ('business', ['تجاره', 'اقتصاد', 'محاسبه', 'اداره اعمال', 'اداره', 'بنوك', 'تسويق', 'سياحه وفنادق', 'فنادق']),
    ('law', ['حقوق', 'قانون', 'شريعه وقانون']),
    ('social', ['اعلام', 'اجتماع', 'خدمه اجتماعيه', 'سياسه', 'اقتصاد منزلي', 'دراسات انسانيه', 'علوم اجتماعيه']),
    ('literature', ['اداب', 'السن', 'لغات', 'ترجمه', 'اللغه', 'لغه']),
    ('psychology', ['psycholog', 'نفس', 'ارشاد', 'صفحه نفسيه']),
    ('sharia', ['شريعه', 'اصول الدين', 'دعوه', 'قران', 'حديث', 'فقه', 'اسلاميه', 'دراسات اسلاميه']),
    ('science', ['علوم', 'رياضيات', 'فيزياء', 'كيمياء', 'احياء', 'جيولوجيا', 'بحوث بيئيه', 'بيئه', 'علوم بحار', 'فلك']),
    ('computing', ['حاسبات', 'معلومات', 'حاسوب', 'نظم معلومات', 'تكنولوجيا المعلومات']),
    ('arts', ['فنون', 'فنون جميله', 'فنون تطبيقيه', 'تصميم', 'موسيقى', 'تربيه فنيه']),
    ('agriculture', ['زراعه', 'بيطري', 'ثروه سمكيه', 'بساتين', 'محاصيل', 'انتاج حيواني']),
    ('sport', ['رياضيه', 'رياضه بدنيه', 'تربيه رياضيه']),
]

def topic_of(college, university):
    s = norm(college) + ' ' + norm(university)
    for slug, kws in TOPIC_RULES:
        for k in kws:
            if norm(k) in s:
                return slug
    return 'other'

def existing_keys(master):
    urls, keys = set(), set()
    dec = json.JSONDecoder()
    with gzip.open(master, 'rt', encoding='utf-8') as f:
        buf = ''
        while '"records"' not in buf or '[' not in buf:
            c = f.read(1 << 20)
            if not c:
                return urls, keys
            buf += c
        buf = buf[buf.index('[', buf.index('"records"')) + 1:]
        while True:
            buf = buf.lstrip(', \n\r\t')
            if not buf or buf[0] == ']':
                c = f.read(1 << 22)
                if not c:
                    break
                buf += c
                continue
            if buf[0] != '{':
                c = f.read(1 << 22)
                if not c:
                    break
                buf += c
                continue
            try:
                obj, end = dec.raw_decode(buf)
            except ValueError:
                c = f.read(1 << 22)
                if not c:
                    break
                buf += c
                continue
            buf = buf[end:]
            u = (obj.get('url') or obj.get('download') or '').strip()
            if u:
                urls.add(u)
            t = obj.get('title') or ''
            if t:
                keys.add(key(t, obj.get('author'), obj.get('year')))
    return urls, keys

def main(csv_path, out_path, master='data/master/theses.json.gz'):
    rows = list(csv.DictReader(open(csv_path, encoding='utf-8-sig')))
    stats = collections.Counter()
    stats['read'] = len(rows)
    urls, keys = existing_keys(master)
    out, seen_url, seen_key = [], set(), set()
    for r in rows:
        g = lambda k: (r.get(k) or '').strip().replace('\u200e', '').replace('\u200f', '')
        miss = [c for c in CORE if not g(c)]
        if miss:
            stats['skipped_missing:' + ','.join(miss)] += 1
            continue
        url = g('رابط_السجل')
        if not url.startswith('http'):
            stats['skipped_bad_url'] += 1
            continue
        title, author, uni, col = g('العنوان'), g('المؤلف'), g('الجامعة'), g('الكلية')
        yr = g('السنة')
        if not yr.isdigit():
            stats['skipped_bad_year'] += 1
            continue
        deg_raw = g('الدرجة')
        deg = 'phd' if 'دكتور' in deg_raw else ('ma' if 'ماجستير' in deg_raw else '')
        if not deg:
            stats['skipped_bad_degree'] += 1
            continue
        k = key(title, author, yr)
        if url in urls or url in seen_url:
            stats['skipped_dup_url'] += 1
            continue
        if k in keys or k in seen_key:
            stats['skipped_dup_title'] += 1
            continue
        seen_url.add(url); seen_key.add(k)
        lang = 'ar' if AR.search(title) else 'en'
        rec = {
            'id': 'mandumah-' + g('id'),
            'title': title,
            'author': author,
            'supervisors': [],
            'year': int(yr),
            'degree': deg,
            'language': lang,
            'university': uni,
            'country': 'مصر',
            'college': col,
            'subjects': [],
            'url': url,
            'download': '',
            'format': '',
            'size_kb': 0,
            'source': 'mandumah',
            'topic': topic_of(col, uni),
            'link_only': True,
            'discussion_status': g('حالة_المناقشة'),
        }
        out.append(rec)
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
    stats['kept'] = len(out)
    stats['topics'] = dict(collections.Counter(r['topic'] for r in out))
    stats['degrees'] = dict(collections.Counter(r['degree'] for r in out))
    stats['langs'] = dict(collections.Counter(r['language'] for r in out))
    stats['universities'] = len(set(r['university'] for r in out))
    stats['colleges'] = len(set(r['college'] for r in out))
    print(json.dumps(stats, ensure_ascii=False, indent=1))

if __name__ == '__main__':
    main(*sys.argv[1:])
