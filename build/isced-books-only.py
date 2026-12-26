#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""إعادة حساب counts['books'] فقط في data/isced.json من نفس منطق isced.py
(بدون إعادة تصنيف الرسائل والمقالات — البوابة بتشغّل isced.py كامل كل 6 ساعات)."""
import gzip, importlib.util, json, os
from collections import Counter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('isced', os.path.join(ROOT, 'build', 'isced.py'))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
b_cnt = Counter()
for f in M.stems('data/books/meta'):
    arr = json.load(gzip.open(f,'rt',encoding='utf-8')) if str(f).endswith('.gz') else M.rd(f)
    if not isinstance(arr, list): continue
    for r in arr:
        code, fld = M.pick(M.SUBJ_MAP, (r[8] if len(r) > 8 else ''), 'src_subject', r[1] if len(r) > 1 else '')
        if M.BOOKS_AUTO.get(r[0]): code, fld = M.BOOKS_AUTO[r[0]], 'auto'
        b_cnt[code or ''] += 1
p = os.path.join(ROOT, 'data', 'isced.json')
out = json.load(open(p, encoding='utf-8'))
out['counts']['books'] = {'total': sum(b_cnt.values()), 'classified': sum(v for k, v in b_cnt.items() if k), 'by_code': dict(b_cnt)}
json.dump(out, open(p + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
os.replace(p + '.tmp', p)
print('books total', out['counts']['books']['total'], 'classified', out['counts']['books']['classified'])
