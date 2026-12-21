#!/usr/bin/env python3
"""حارس: يمنع أي فلتر من شيل سجلات الملفات المولّدة (shamela-*, patent-*).
الملفات دي مش متخزنة — بتتولد لحظة الطلب، فحقول الملف عندها فاضية بطبيعتها.
بيشتغل قبل أي بناء وبيفشل لو العدد قل عن آخر نشرة."""
import gzip, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(ROOT, 'data', 'generated-counts.json')

def count_books():
    p = os.path.join(ROOT, 'data', 'books', 'books.jsonl.gz')
    n = 0
    if os.path.exists(p):
        with gzip.open(p, 'rt', encoding='utf-8') as f:
            for line in f:
                if line.strip() and json.loads(line)[0].startswith('shamela-'):
                    n += 1
    return n

def count_patents():
    p = os.path.join(ROOT, 'data', 'patents', 'manifest.json')
    try:
        return json.load(open(p, encoding='utf-8')).get('count', 0)
    except Exception:
        return 0

cur = {'shamela': count_books(), 'patents': count_patents()}
prev = {}
if os.path.exists(STATE):
    try:
        prev = json.load(open(STATE, encoding='utf-8'))
    except Exception:
        prev = {}
bad = []
for k, v in cur.items():
    if prev.get(k) is not None and v < prev[k]:
        bad.append(f'{k}: {prev[k]} → {v}')
if bad:
    print('⚠️ حارس الملفات المولّدة: عدد السجلات قل! ' + ' | '.join(bad), file=sys.stderr)
    print('⚠️ ممنوع أي فلتر يشيل shamela-* أو patent-* — راجع الفلتر قبل النشر.', file=sys.stderr)
    sys.exit(1)
json.dump(cur, open(STATE, 'w', encoding='utf-8'), ensure_ascii=False)
print('حارس الملفات المولّدة: shamela %d · patents %d — تمام' % (cur['shamela'], cur['patents']))
