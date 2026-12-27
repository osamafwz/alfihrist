#!/usr/bin/env python3
"""تحديث سجلات رسائل AUC (fount.aucegypt.edu/etds) بملفات PDF كاملة متحققة.

الاستخدام: python3 scripts/auce-attach.py <csv> [master]
- يطابق على رقم الـetds: id = auce-<n>
- الموجود: يحدّث download/pages/format (ورابط السجل لو ناقص)
- غير الموجود: يضيفه كسجل جديد بنفس مخطّط الرسائل
"""
import sys, csv, gzip, json, os, re, shutil, hashlib

AR = re.compile(r'[\u0600-\u06FF]')
NUM = re.compile(r'/(retro_)?etds/(\d+)')

def norm(s):
    s = str(s or '').strip()
    s = re.sub(r'[\u064B-\u0652\u0670\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    s = re.sub(r'[^\w\u0600-\u06FF]+', ' ', s)
    return re.sub(r'\s+', ' ', s).strip().lower()

def topic_of(college):
    s = norm(college)
    rules = [('law', ['حقوق', 'قانون']), ('medicine', ['طب', 'صيدل', 'صحه', 'تمريض']),
             ('engineering', ['هندس', 'معمار']), ('business', ['تجاره', 'اقتصاد', 'اداره']),
             ('education', ['تربيه']), ('literature', ['اداب', 'لغه', 'ترجمه']),
             ('science', ['علوم', 'رياضيات', 'فيزياء', 'كيمياء', 'احياء']),
             ('computing', ['حاسبات', 'حاسوب', 'معلومات']), ('social', ['اعلام', 'اجتماع', 'سياسه'])]
    for slug, kws in rules:
        if any(norm(k) in s for k in kws):
            return slug
    return 'other'

def main(csv_path, master='data/master/theses.json.gz'):
    rows = list(csv.DictReader(open(csv_path, encoding='utf-8-sig')))
    want = {}
    bad = 0
    for r in rows:
        url = (r.get('رابط صفحة السجل') or '').strip()
        pdf = (r.get('رابط PDF الكامل') or '').strip()
        m = NUM.search(url)
        if not m or not pdf:
            bad += 1
            continue
        uni_col = (r.get('الجامعة/الكلية') or '').strip()
        college = uni_col.split(' - ', 1)[1].strip() if ' - ' in uni_col else (r.get('القسم') or '').strip()
        deg_raw = (r.get('الدرجة') or '').strip()
        deg = 'phd' if deg_raw.lower().startswith('ph') else ('ma' if deg_raw else '')
        title = (r.get('العنوان') or '').strip()
        sup = (r.get('المشرف') or '').strip()
        yr = (r.get('السنة') or '').strip()
        rid = 'auce-' + ('retro-' if m.group(1) else '') + m.group(2)
        want[rid] = {
            'title': title, 'author': (r.get('المؤلف') or '').strip(),
            'year': int(yr) if yr.isdigit() else None, 'degree': deg,
            'university': 'الجامعة الأمريكية بالقاهرة', 'college': college,
            'url': url, 'download': pdf, 'pages': (r.get('عدد الصفحات') or '').strip(),
            'supervisors': [sup] if sup else [],
            'language': 'ar' if AR.search(title) else 'en',
            'topic': topic_of(college),
        }
    print('csv_rows', len(rows), 'unique_etds', len(want), 'skipped_bad', bad)

    dec = json.JSONDecoder()
    updated = set()
    added = 0
    total = 0
    tmp = master + '.tmp'
    with gzip.open(master, 'rt', encoding='utf-8') as f, gzip.open(tmp, 'wt', encoding='utf-8', compresslevel=6) as w:
        buf = ''
        while '"records"' not in buf or '[' not in buf:
            c = f.read(1 << 20)
            if not c:
                raise SystemExit('head not found')
            buf += c
        i = buf.index('[', buf.index('"records"'))
        w.write(buf[:i + 1])
        buf = buf[i + 1:]
        first = True
        pos = 0
        while True:
            n = len(buf)
            while pos < n and buf[pos] in ', \n\r\t':
                pos += 1
            if pos >= n or buf[pos] == ']':
                c = f.read(1 << 22)
                if not c:
                    break
                buf = buf[pos:] + c; pos = 0; continue
            if buf[pos] != '{':
                c = f.read(1 << 22)
                if not c:
                    break
                buf = buf[pos:] + c; pos = 0; continue
            try:
                obj, end = dec.raw_decode(buf, pos)
            except ValueError:
                c = f.read(1 << 22)
                if not c:
                    raise SystemExit('truncated element')
                buf = buf[pos:] + c; pos = 0; continue
            pos = end
            total += 1
            rid = obj.get('id') or ''
            if rid in want:
                wv = want[rid]
                obj['download'] = wv['download']
                obj['format'] = 'application/pdf'
                if wv['pages']:
                    obj['pages'] = wv['pages']
                if not (obj.get('url') or '').strip():
                    obj['url'] = wv['url']
                # تكملة الحقول الفاضية من الملف (مش تخمين: نفس السجل من المصدر)
                if not obj.get('year') and wv['year']:
                    obj['year'] = wv['year']
                if not (obj.get('degree') or '').strip() and wv['degree']:
                    obj['degree'] = wv['degree']
                if not (obj.get('college') or '').strip() and wv['college']:
                    obj['college'] = wv['college']
                if not (obj.get('author') or '').strip() and wv['author']:
                    obj['author'] = wv['author']
                obj.pop('link_only', None)
                updated.add(rid)
            w.write(('' if first else ',') + json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
            first = False
        for rid, wv in want.items():
            if rid in updated:
                continue
            rec = {'id': rid, 'title': wv['title'], 'title_en': '' if AR.search(wv['title']) else wv['title'],
                   'author': wv['author'], 'supervisors': wv['supervisors'], 'year': wv['year'] or '',
                   'degree': wv['degree'], 'language': wv['language'], 'university': wv['university'],
                   'country': 'مصر', 'college': wv['college'], 'subjects': [], 'url': wv['url'],
                   'download': wv['download'], 'format': 'application/pdf', 'size_kb': 0,
                   'source': 'auce', 'topic': wv['topic'], 'pages': wv['pages']}
            w.write(',' + json.dumps(rec, ensure_ascii=False, separators=(',', ':')))
            added += 1
        w.write(']}')
    shutil.move(tmp, master)
    print(json.dumps({'master_total': total, 'updated': len(updated), 'added': added,
                      'missing_after': sorted(set(want) - updated)[:10]}, ensure_ascii=False))

if __name__ == '__main__':
    main(*sys.argv[1:])
