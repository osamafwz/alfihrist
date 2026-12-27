#!/usr/bin/env python3
"""يسجّل عناوين نور اللي ملهاش ملف عندنا في data/noor_pending_titles.csv.

الملف مش فهرس: title, author, category — ووكيل المطابقة بيقراه يدوّر لها ملفات.
المطابقة: (عنوان مطبَّع، مؤلف مطبَّع) ضد ماستر الكتب. الموجود بيتخطّى.
الكتابة: إضافة على الموجود مع منع تكرار بالمفتاح، عبر ملف .tmp ثم os.replace.
"""
import argparse, csv, gzip, os, re, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MASTER = os.path.join(ROOT, 'data', 'master', 'books', 'books.jsonl.gz')
OUT = os.path.join(ROOT, 'data', 'noor_pending_titles.csv')
FIELDS = ['title', 'author', 'category']


def norm(s):
    s = unicodedata.normalize('NFKC', s or '')
    s = re.sub(r'[\u064B-\u0652\u0640]', '', s)
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip().lower()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', nargs='+', required=True)
    a = ap.parse_args()

    have = set()
    for line in gzip.open(MASTER, 'rt', encoding='utf-8'):
        r = json.loads(line)
        have.add((norm(r[1]), norm(r[2])))

    rows = []
    seen = set()
    if os.path.exists(OUT):
        for r in csv.DictReader(open(OUT, encoding='utf-8-sig')):
            k = (norm(r.get('title')), norm(r.get('author')))
            if k not in seen:
                seen.add(k)
                rows.append({f: r.get(f, '') for f in FIELDS})

    added = matched = 0
    for p in a.csv:
        for r in csv.DictReader(open(p, encoding='utf-8-sig')):
            title = (r.get('العنوان') or r.get('title') or '').strip()
            author = (r.get('المؤلف') or r.get('author') or '').strip()
            cat = (r.get('التصنيف الرئيسي') or r.get('category') or '').strip()
            if not title:
                continue
            k = (norm(title), norm(author))
            if k in have:
                matched += 1
                continue
            if k in seen:
                continue
            seen.add(k)
            rows.append({'title': title, 'author': author, 'category': cat})
            added += 1

    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)
    os.replace(tmp, OUT)
    print({'matched_in_master': matched, 'added_pending': added, 'total_pending': len(rows)})


if __name__ == '__main__':
    import json
    main()
