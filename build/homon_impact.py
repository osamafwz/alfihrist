#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حصر أثر الكلمات المشتركة دلالياً: كم سجل في الموقع كله فيه كل كلمة."""
import sys, os, json, gzip, glob, re
from collections import Counter

ROOT = '/downloads/alfihrist'
sys.path.insert(0, ROOT + '/build')
import isced as I

CAND = ['الاثار','الغذاء','البيئه','الحمايه','المعلومات','مهارات','الشعر','التوظيف','النقل','الدفاع',
        'الاداره','التنظيم','الطاقه','الخدمه','الرعايه','السوق','الشبكه','الماده','الحمل','البريد',
        'الطفل','المراه','الجريمه','العنف','الصحه','الامن','القانون','الفن','التاريخ','اللغه',
        'المجتمع','الرياضه','الاستثمار','المخاطر','الاعلام','الاتصال','البيانات','الجوده','التخطيط','التصميم',
        'التربيه','التعليم','العداله','الحرب','البنك','الخليه','المسرح','الروايه','الحديث','الاثر']

def rd(p):
    if p.endswith('.gz'):
        return json.load(gzip.open(p, 'rt', encoding='utf-8'))
    if os.path.exists(p + '.gz'):
        return json.load(gzip.open(p + '.gz', 'rt', encoding='utf-8'))
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    return None

words = [I.norm(w) for w in CAND]
PAT = re.compile(r'(?<![\w\u0621-\u064A])(?:ال)?(?:' + '|'.join(re.escape(w) for w in sorted(set(words), key=len, reverse=True)) + r')(?![\w\u0621-\u064A])')
cnt = Counter()

def scan(text):
    t = I.norm(text or '')
    if not t:
        return
    seen = set()
    for m in PAT.finditer(t):
        w = m.group(0)
        for cand in (w, w[2:] if w.startswith('ال') else None):
            if cand in words:
                seen.add(cand)
    for w in seen:
        cnt[w] += 1

for f in sorted(glob.glob(os.path.join(ROOT, 'data/rec/*.json*'))):
    recs = rd(f[:-3] if f.endswith('.gz') else f)
    if not recs:
        continue
    for rid, d in recs.items():
        scan((d[4] or '') + ' ' + (d[10] or '') + ' ' + (d[0] or d[1] or ''))
for pat, idx in (('data/books/meta/*.json*', 8), ('data/art/meta/*.json*', 3)):
    for f in sorted(glob.glob(os.path.join(ROOT, pat))):
        arr = rd(f[:-3] if f.endswith('.gz') else f)
        if not isinstance(arr, list):
            continue
        for r in arr:
            scan(((r[idx] if len(r) > idx else '') or '') + ' ' + ((r[1] if len(r) > 1 else '') or ''))

top = cnt.most_common(30)
json.dump({'top30': [[w, n] for w, n in top]}, open('/tmp/homon.json', 'w'), ensure_ascii=False, indent=1)
for w, n in top:
    print(f'{w}\t{n}')
